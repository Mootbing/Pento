import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View, Text } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
} from "react-native-reanimated";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { useStore, Tool } from "../../store/useStore";

// Menu configuration
const ORBIT_1_RADIUS = 85;
const ORBIT_2_RADIUS = 155;
const ITEM_SIZE = 54;
const SPRING_CONFIG = {
  damping: 18,
  stiffness: 180,
  mass: 0.5,
};

// Menu items structure
interface MenuItem {
  id: string;
  label: string;
  icon: string;
  children?: MenuItem[];
}

const MENU_ITEMS: MenuItem[] = [
  {
    id: "tools",
    label: "Tools",
    icon: "✎",
    children: [
      { id: "pen", label: "Pen", icon: "🖊" },
      { id: "pencil", label: "Pencil", icon: "✏" },
      { id: "eraser", label: "Eraser", icon: "◯" },
    ],
  },
  {
    id: "actions",
    label: "Actions",
    icon: "⚡",
    children: [
      { id: "close", label: "Close", icon: "←" },
      { id: "clear", label: "Clear", icon: "✕" },
      { id: "invert", label: "Invert", icon: "◐" },
      { id: "share", label: "Share", icon: "↗" },
    ],
  },
  {
    id: "ai",
    label: "AI",
    icon: "✦",
    children: [
      { id: "fix", label: "Fix Text", icon: "T" },
      { id: "companion", label: "Companion", icon: "◈" },
    ],
  },
];

interface OrbitsMenuProps {
  onClose: () => void;
  onSelectTool: (tool: Tool) => void;
  onAction: (action: string) => void;
}

// Calculate position on circle
const getPositionOnCircle = (
  index: number,
  total: number,
  radius: number,
  centerX: number,
  centerY: number,
  startAngle: number = -Math.PI / 2 // Start from top
): { x: number; y: number } => {
  const angleStep = (2 * Math.PI) / total;
  const angle = startAngle + index * angleStep;
  return {
    x: centerX + radius * Math.cos(angle),
    y: centerY + radius * Math.sin(angle),
  };
};

// Get angle from center to point (normalized to 0-2PI)
const getAngleFromCenter = (
  x: number,
  y: number,
  centerX: number,
  centerY: number
): number => {
  let angle = Math.atan2(y - centerY, x - centerX);
  if (angle < 0) angle += 2 * Math.PI;
  return angle;
};

// Get distance from center
const getDistanceFromCenter = (
  x: number,
  y: number,
  centerX: number,
  centerY: number
): number => {
  return Math.sqrt(Math.pow(x - centerX, 2) + Math.pow(y - centerY, 2));
};

// Find item index at angle (returns -1 if none)
const findItemIndexAtAngle = (
  angle: number,
  itemCount: number,
  startAngle: number = -Math.PI / 2
): number => {
  const angleStep = (2 * Math.PI) / itemCount;

  // Normalize the start angle to 0-2PI
  let normalizedStartAngle = startAngle;
  while (normalizedStartAngle < 0) normalizedStartAngle += 2 * Math.PI;

  for (let i = 0; i < itemCount; i++) {
    let itemAngle = normalizedStartAngle + i * angleStep;
    while (itemAngle >= 2 * Math.PI) itemAngle -= 2 * Math.PI;

    // Calculate angular difference
    let angleDiff = Math.abs(angle - itemAngle);
    if (angleDiff > Math.PI) angleDiff = 2 * Math.PI - angleDiff;

    // Check if within item's angular sector (half the step on each side)
    if (angleDiff <= angleStep / 2) {
      return i;
    }
  }

  return -1;
};

// Single menu item component with proper animation
const OrbitItem = React.memo(function OrbitItem({
  item,
  x,
  y,
  isSelected,
  isVisible,
  theme,
}: {
  item: MenuItem;
  x: number;
  y: number;
  isSelected: boolean;
  isVisible: boolean;
  theme: "light" | "dark";
}) {
  const scale = useSharedValue(0);

  useEffect(() => {
    if (isVisible) {
      scale.value = withSpring(1, SPRING_CONFIG);
    } else {
      scale.value = withTiming(0, { duration: 150 });
    }
  }, [isVisible]);

  const animatedStyle = useAnimatedStyle(() => {
    const itemScale = isSelected
      ? interpolate(scale.value, [0, 1], [0, 1.15])
      : scale.value;
    return {
      transform: [
        { translateX: x - ITEM_SIZE / 2 },
        { translateY: y - ITEM_SIZE / 2 },
        { scale: itemScale },
      ],
      opacity: scale.value,
    };
  });

  const textColor = theme === "light" ? "#000000" : "#FFFFFF";
  const bgColor = isSelected
    ? theme === "light"
      ? "#000000"
      : "#FFFFFF"
    : "transparent";
  const selectedTextColor = theme === "light" ? "#FFFFFF" : "#000000";

  return (
    <Animated.View
      style={[
        styles.menuItem,
        animatedStyle,
        {
          backgroundColor: bgColor,
          borderColor: textColor,
        },
      ]}
    >
      <Text
        style={[
          styles.menuIcon,
          { color: isSelected ? selectedTextColor : textColor },
        ]}
      >
        {item.icon}
      </Text>
      <Text
        style={[
          styles.menuLabel,
          { color: isSelected ? selectedTextColor : textColor },
        ]}
        numberOfLines={1}
      >
        {item.label}
      </Text>
    </Animated.View>
  );
});

export const OrbitsMenu: React.FC<OrbitsMenuProps> = ({
  onClose,
  onSelectTool,
  onAction,
}) => {
  const { width, height } = useWindowDimensions();
  const theme = useStore((s) => s.theme);
  const menuPosition = useStore((s) => s.menuPosition);
  const setMenuOpen = useStore((s) => s.setMenuOpen);

  // Animation values
  const orbit1Scale = useSharedValue(0);
  const orbit2Scale = useSharedValue(0);
  const overlayOpacity = useSharedValue(0);

  // Orbit 1 is always visible once menu opens
  const [orbit1Visible, setOrbit1Visible] = useState(false);
  const [orbit2Visible, setOrbit2Visible] = useState(false);

  // Selection state
  const [selectedOrbit1Index, setSelectedOrbit1Index] = useState(-1);
  const [selectedOrbit2Index, setSelectedOrbit2Index] = useState(-1);
  const [activeOrbit1ItemId, setActiveOrbit1ItemId] = useState<string | null>(null);

  // Haptic tracking refs
  const lastHapticOrbit1 = useRef(-1);
  const lastHapticOrbit2 = useRef(-1);

  // Menu center (clamped to screen bounds)
  const centerX = Math.max(
    ORBIT_2_RADIUS + 20,
    Math.min(width - ORBIT_2_RADIUS - 20, menuPosition.x)
  );
  const centerY = Math.max(
    ORBIT_2_RADIUS + 20,
    Math.min(height - ORBIT_2_RADIUS - 20, menuPosition.y)
  );

  // Open animation - show orbit 1 immediately
  useEffect(() => {
    overlayOpacity.value = withTiming(1, { duration: 200 });
    orbit1Scale.value = withSpring(1, SPRING_CONFIG);
    setOrbit1Visible(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, []);

  // Haptic feedback helper
  const triggerHaptic = useCallback(
    (type: "light" | "medium" | "selection") => {
      switch (type) {
        case "light":
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          break;
        case "medium":
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          break;
        case "selection":
          Haptics.selectionAsync();
          break;
      }
    },
    []
  );

  // Handle final selection
  const handleSelect = useCallback(
    (itemId: string) => {
      // Tools
      if (itemId === "pen" || itemId === "pencil" || itemId === "eraser") {
        onSelectTool(itemId as Tool);
        return;
      }

      // Actions
      onAction(itemId);
    },
    [onSelectTool, onAction]
  );

  // Close menu helper
  const closeMenu = useCallback(() => {
    setOrbit1Visible(false);
    setOrbit2Visible(false);
    orbit1Scale.value = withTiming(0, { duration: 150 });
    orbit2Scale.value = withTiming(0, { duration: 150 });
    overlayOpacity.value = withTiming(0, { duration: 150 });
    setTimeout(() => {
      setMenuOpen(false);
      onClose();
    }, 150);
  }, [onClose, setMenuOpen]);

  // Update selection based on position
  const updateSelection = useCallback(
    (x: number, y: number) => {
      const distance = getDistanceFromCenter(x, y, centerX, centerY);
      const angle = getAngleFromCenter(x, y, centerX, centerY);

      // Define orbit zones with some tolerance
      const orbit1Inner = ORBIT_1_RADIUS - ITEM_SIZE / 2 - 10;
      const orbit1Outer = ORBIT_1_RADIUS + ITEM_SIZE / 2 + 10;
      const orbit2Inner = ORBIT_2_RADIUS - ITEM_SIZE / 2 - 10;
      const orbit2Outer = ORBIT_2_RADIUS + ITEM_SIZE / 2 + 10;

      const inOrbit1 = distance >= orbit1Inner && distance <= orbit1Outer;
      const inOrbit2 = distance >= orbit2Inner && distance <= orbit2Outer;

      if (inOrbit1) {
        const index = findItemIndexAtAngle(angle, MENU_ITEMS.length);
        if (index !== -1) {
          if (index !== selectedOrbit1Index) {
            setSelectedOrbit1Index(index);
            setSelectedOrbit2Index(-1);

            // Haptic feedback
            if (index !== lastHapticOrbit1.current) {
              triggerHaptic("light");
              lastHapticOrbit1.current = index;
            }

            // Show Orbit 2 if item has children
            const item = MENU_ITEMS[index];
            if (item.children && item.children.length > 0) {
              setActiveOrbit1ItemId(item.id);
              setOrbit2Visible(true);
              orbit2Scale.value = withSpring(1, SPRING_CONFIG);
            } else {
              setActiveOrbit1ItemId(null);
              setOrbit2Visible(false);
              orbit2Scale.value = withTiming(0, { duration: 150 });
            }
          }
        }
        lastHapticOrbit2.current = -1;
      } else if (inOrbit2 && activeOrbit1ItemId && orbit2Visible) {
        const parentItem = MENU_ITEMS.find((m) => m.id === activeOrbit1ItemId);
        if (parentItem?.children) {
          const index = findItemIndexAtAngle(angle, parentItem.children.length);
          if (index !== -1 && index !== selectedOrbit2Index) {
            setSelectedOrbit2Index(index);

            // Haptic feedback
            if (index !== lastHapticOrbit2.current) {
              triggerHaptic("selection");
              lastHapticOrbit2.current = index;
            }
          }
        }
      } else if (distance < orbit1Inner) {
        // Inside center - keep orbit 1 selection but deselect orbit 2
        if (selectedOrbit2Index !== -1) {
          setSelectedOrbit2Index(-1);
          lastHapticOrbit2.current = -1;
        }
      } else if (distance > orbit2Outer) {
        // Outside all orbits - deselect everything
        if (selectedOrbit1Index !== -1 || selectedOrbit2Index !== -1) {
          setSelectedOrbit1Index(-1);
          setSelectedOrbit2Index(-1);
          setActiveOrbit1ItemId(null);
          setOrbit2Visible(false);
          orbit2Scale.value = withTiming(0, { duration: 150 });
          lastHapticOrbit1.current = -1;
          lastHapticOrbit2.current = -1;
        }
      }
    },
    [centerX, centerY, selectedOrbit1Index, selectedOrbit2Index, activeOrbit1ItemId, orbit2Visible, triggerHaptic]
  );

  // Handle gesture end
  const handleGestureEnd = useCallback(() => {
    // Check if we have a selection in Orbit 2
    if (selectedOrbit2Index >= 0 && activeOrbit1ItemId) {
      const parentItem = MENU_ITEMS.find((m) => m.id === activeOrbit1ItemId);
      const selectedItem = parentItem?.children?.[selectedOrbit2Index];
      if (selectedItem) {
        triggerHaptic("medium");
        handleSelect(selectedItem.id);
      }
    }

    closeMenu();
  }, [selectedOrbit2Index, activeOrbit1ItemId, handleSelect, closeMenu, triggerHaptic]);

  // Pan gesture for menu interaction
  const panGesture = Gesture.Pan()
    .onUpdate((e) => {
      runOnJS(updateSelection)(e.x, e.y);
    })
    .onEnd(() => {
      runOnJS(handleGestureEnd)();
    });

  // Tap gesture to close
  const tapGesture = Gesture.Tap().onEnd(() => {
    runOnJS(closeMenu)();
  });

  const composedGesture = Gesture.Simultaneous(panGesture, tapGesture);

  // Animated styles
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const orbit1RingStyle = useAnimatedStyle(() => ({
    opacity: orbit1Scale.value,
    transform: [{ scale: orbit1Scale.value }],
  }));

  const orbit2RingStyle = useAnimatedStyle(() => ({
    opacity: orbit2Scale.value,
    transform: [{ scale: orbit2Scale.value }],
  }));

  // Overlay background
  const overlayColor =
    theme === "light" ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.85)";

  // Get current active parent for orbit 2
  const activeParent = MENU_ITEMS.find((m) => m.id === activeOrbit1ItemId);

  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <GestureDetector gesture={composedGesture}>
        <Animated.View style={[styles.overlay, overlayStyle, { backgroundColor: overlayColor }]}>
          {/* Center indicator */}
          <View
            style={[
              styles.centerDot,
              {
                left: centerX - 5,
                top: centerY - 5,
                backgroundColor: theme === "light" ? "#000" : "#FFF",
              },
            ]}
          />

          {/* Orbit 1 ring guide */}
          <Animated.View
            style={[
              styles.orbitRing,
              orbit1RingStyle,
              {
                left: centerX - ORBIT_1_RADIUS,
                top: centerY - ORBIT_1_RADIUS,
                width: ORBIT_1_RADIUS * 2,
                height: ORBIT_1_RADIUS * 2,
                borderColor: theme === "light" ? "#00000020" : "#FFFFFF20",
              },
            ]}
            pointerEvents="none"
          />

          {/* Orbit 2 ring guide */}
          {activeParent?.children && (
            <Animated.View
              style={[
                styles.orbitRing,
                orbit2RingStyle,
                {
                  left: centerX - ORBIT_2_RADIUS,
                  top: centerY - ORBIT_2_RADIUS,
                  width: ORBIT_2_RADIUS * 2,
                  height: ORBIT_2_RADIUS * 2,
                  borderColor: theme === "light" ? "#00000015" : "#FFFFFF15",
                },
              ]}
              pointerEvents="none"
            />
          )}

          {/* Orbit 1 - Main Ring Items */}
          {MENU_ITEMS.map((item, index) => {
            const pos = getPositionOnCircle(
              index,
              MENU_ITEMS.length,
              ORBIT_1_RADIUS,
              centerX,
              centerY
            );
            return (
              <OrbitItem
                key={item.id}
                item={item}
                x={pos.x}
                y={pos.y}
                isSelected={selectedOrbit1Index === index}
                isVisible={orbit1Visible}
                theme={theme}
              />
            );
          })}

          {/* Orbit 2 - Sub Ring Items */}
          {activeParent?.children?.map((item, index) => {
            const pos = getPositionOnCircle(
              index,
              activeParent.children!.length,
              ORBIT_2_RADIUS,
              centerX,
              centerY
            );
            return (
              <OrbitItem
                key={item.id}
                item={item}
                x={pos.x}
                y={pos.y}
                isSelected={selectedOrbit2Index === index}
                isVisible={orbit2Visible}
                theme={theme}
              />
            );
          })}
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
  orbitRing: {
    position: "absolute",
    borderRadius: 9999,
    borderWidth: 1,
  },
  centerDot: {
    position: "absolute",
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  menuItem: {
    position: "absolute",
    width: ITEM_SIZE,
    height: ITEM_SIZE,
    borderRadius: ITEM_SIZE / 2,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  menuIcon: {
    fontSize: 18,
    fontWeight: "600",
  },
  menuLabel: {
    fontSize: 9,
    fontFamily: "System",
    fontWeight: "500",
    marginTop: 1,
  },
});

export default OrbitsMenu;
