import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View, Text } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Easing,
} from "react-native-reanimated";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useStore, Tool, EraserMode } from "../../store/useStore";

// Menu configuration
const ORBIT_RADIUS = 90;
const ITEM_SIZE = 58;
const CENTER_SIZE = 40;
const SWIPE_THRESHOLD = 30; // Distance needed to select a direction
const SPRING_CONFIG = {
  damping: 20,
  stiffness: 200,
  mass: 0.5,
};

// Menu items structure with nested children support
interface MenuItem {
  id: string;
  label: string;
  icon: string;
  children?: MenuItem[];
}

// Root menu items - arranged as a d-pad
const MENU_ITEMS: MenuItem[] = [
  {
    id: "tools",
    label: "Tools",
    icon: "✎",
    children: [
      { id: "pen", label: "Pen", icon: "🖊" },
      { id: "pencil", label: "Pencil", icon: "✏" },
      {
        id: "eraser",
        label: "Eraser",
        icon: "◯",
        children: [
          { id: "eraser-point", label: "Point", icon: "●" },
          { id: "eraser-stroke", label: "Stroke", icon: "╲" },
        ],
      },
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
  onSelectEraserMode: (mode: EraserMode) => void;
  onAction: (action: string) => void;
}

// Get angle from center (0 = right, PI/2 = down, PI = left, -PI/2 = up)
const getAngle = (dx: number, dy: number): number => {
  return Math.atan2(dy, dx);
};

// Get distance from center
const getDistance = (dx: number, dy: number): number => {
  return Math.sqrt(dx * dx + dy * dy);
};

// Find which item index is closest to the angle
const findItemAtAngle = (angle: number, itemCount: number): number => {
  if (itemCount === 0) return -1;

  const angleStep = (2 * Math.PI) / itemCount;
  // Offset so first item is at top (-PI/2)
  const startAngle = -Math.PI / 2;

  // Normalize angle to 0-2PI
  let normalizedAngle = angle - startAngle;
  while (normalizedAngle < 0) normalizedAngle += 2 * Math.PI;
  while (normalizedAngle >= 2 * Math.PI) normalizedAngle -= 2 * Math.PI;

  const index = Math.round(normalizedAngle / angleStep) % itemCount;
  return index;
};

// Calculate position for item at index
const getItemPosition = (index: number, total: number, radius: number): { x: number; y: number } => {
  const angleStep = (2 * Math.PI) / total;
  const angle = -Math.PI / 2 + index * angleStep; // Start from top
  return {
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
  };
};

// Menu item component
const OrbitItem = React.memo(function OrbitItem({
  item,
  index,
  total,
  isSelected,
  scale,
  theme,
}: {
  item: MenuItem;
  index: number;
  total: number;
  isSelected: boolean;
  scale: Animated.SharedValue<number>;
  theme: "light" | "dark";
}) {
  const pos = getItemPosition(index, total, ORBIT_RADIUS);

  const animatedStyle = useAnimatedStyle(() => {
    const itemScale = isSelected ? 1.2 : 1;
    return {
      transform: [
        { translateX: pos.x - ITEM_SIZE / 2 },
        { translateY: pos.y - ITEM_SIZE / 2 },
        { scale: scale.value * itemScale },
      ],
      opacity: scale.value,
    };
  });

  const textColor = theme === "light" ? "#000000" : "#FFFFFF";
  const selectedTextColor = theme === "light" ? "#FFFFFF" : "#000000";
  const blurTint = theme === "light" ? "light" : "dark";

  return (
    <Animated.View style={[styles.menuItemOuter, animatedStyle]}>
      <View style={styles.menuItemContainer}>
        <BlurView
          intensity={isSelected ? 100 : 60}
          tint={isSelected ? (theme === "light" ? "dark" : "light") : blurTint}
          style={styles.menuItemBlur}
        >
          <View
            style={[
              styles.menuItemInner,
              {
                backgroundColor: isSelected
                  ? theme === "light"
                    ? "rgba(0,0,0,0.7)"
                    : "rgba(255,255,255,0.7)"
                  : theme === "light"
                  ? "rgba(255,255,255,0.3)"
                  : "rgba(0,0,0,0.3)",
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
          </View>
        </BlurView>
      </View>
    </Animated.View>
  );
});

// Breadcrumb indicator showing navigation path
const Breadcrumb = React.memo(function Breadcrumb({
  path,
  theme,
}: {
  path: string[];
  theme: "light" | "dark";
}) {
  if (path.length === 0) return null;

  const textColor = theme === "light" ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.5)";

  return (
    <View style={styles.breadcrumb}>
      <Text style={[styles.breadcrumbText, { color: textColor }]}>
        {path.join(" › ")}
      </Text>
    </View>
  );
});

export const OrbitsMenu: React.FC<OrbitsMenuProps> = ({
  onClose,
  onSelectTool,
  onSelectEraserMode,
  onAction,
}) => {
  const { width, height } = useWindowDimensions();
  const theme = useStore((s) => s.theme);
  const menuPosition = useStore((s) => s.menuPosition);
  const setMenuOpen = useStore((s) => s.setMenuOpen);

  // Current menu state
  const [currentItems, setCurrentItems] = useState<MenuItem[]>(MENU_ITEMS);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [navigationPath, setNavigationPath] = useState<string[]>([]);

  // Animation values
  const menuScale = useSharedValue(0);
  const overlayOpacity = useSharedValue(0);
  const transitionProgress = useSharedValue(1);

  // Track gesture state
  const lastSelectedRef = useRef(-1);
  const hasNavigatedRef = useRef(false);

  // Menu center (clamped to screen bounds)
  const centerX = Math.max(
    ORBIT_RADIUS + ITEM_SIZE,
    Math.min(width - ORBIT_RADIUS - ITEM_SIZE, menuPosition.x)
  );
  const centerY = Math.max(
    ORBIT_RADIUS + ITEM_SIZE + 40,
    Math.min(height - ORBIT_RADIUS - ITEM_SIZE, menuPosition.y)
  );

  // Open animation
  useEffect(() => {
    overlayOpacity.value = withTiming(1, { duration: 200 });
    menuScale.value = withSpring(1, SPRING_CONFIG);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, []);

  // Navigate to submenu
  const navigateToSubmenu = useCallback((item: MenuItem) => {
    if (!item.children || item.children.length === 0) return;

    // Animate transition
    transitionProgress.value = 0;
    transitionProgress.value = withTiming(1, {
      duration: 200,
      easing: Easing.out(Easing.cubic)
    });

    setCurrentItems(item.children);
    setNavigationPath(prev => [...prev, item.label]);
    setSelectedIndex(-1);
    hasNavigatedRef.current = true;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [transitionProgress]);

  // Navigate back
  const navigateBack = useCallback(() => {
    if (navigationPath.length === 0) return;

    // Find parent menu
    let items = MENU_ITEMS;
    const newPath = [...navigationPath];
    newPath.pop();

    for (const label of newPath) {
      const found = items.find(i => i.label === label);
      if (found?.children) {
        items = found.children;
      }
    }

    transitionProgress.value = 0;
    transitionProgress.value = withTiming(1, {
      duration: 200,
      easing: Easing.out(Easing.cubic)
    });

    setCurrentItems(items);
    setNavigationPath(newPath);
    setSelectedIndex(-1);

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [navigationPath, transitionProgress]);

  // Handle final selection
  const handleSelect = useCallback(
    (itemId: string) => {
      // Drawing tools
      if (itemId === "pen" || itemId === "pencil") {
        onSelectTool(itemId as Tool);
        return;
      }

      // Eraser modes
      if (itemId.startsWith("eraser-")) {
        const eraserMode = itemId.replace("eraser-", "") as EraserMode;
        onSelectEraserMode(eraserMode);
        return;
      }

      // Actions
      onAction(itemId);
    },
    [onSelectTool, onSelectEraserMode, onAction]
  );

  // Close menu
  const closeMenu = useCallback(() => {
    menuScale.value = withTiming(0, { duration: 150 });
    overlayOpacity.value = withTiming(0, { duration: 150 });
    setTimeout(() => {
      setMenuOpen(false);
      onClose();
    }, 150);
  }, [onClose, setMenuOpen, menuScale, overlayOpacity]);

  // Update selection based on gesture position
  const updateSelection = useCallback(
    (x: number, y: number) => {
      const dx = x - centerX;
      const dy = y - centerY;
      const distance = getDistance(dx, dy);

      if (distance < SWIPE_THRESHOLD) {
        // In center - deselect
        if (selectedIndex !== -1) {
          setSelectedIndex(-1);
        }
        return;
      }

      const angle = getAngle(dx, dy);
      const index = findItemAtAngle(angle, currentItems.length);

      if (index !== selectedIndex) {
        setSelectedIndex(index);
        if (index !== lastSelectedRef.current) {
          Haptics.selectionAsync();
          lastSelectedRef.current = index;
        }
      }
    },
    [centerX, centerY, currentItems.length, selectedIndex]
  );

  // Handle gesture end
  const handleGestureEnd = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < currentItems.length) {
      const selectedItem = currentItems[selectedIndex];

      if (selectedItem.children && selectedItem.children.length > 0) {
        // Navigate to submenu
        navigateToSubmenu(selectedItem);
      } else {
        // Select item and close
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        handleSelect(selectedItem.id);
        closeMenu();
      }
    } else if (!hasNavigatedRef.current) {
      // Released in center without navigation - close menu
      closeMenu();
    }

    // Reset for next gesture
    hasNavigatedRef.current = false;
    lastSelectedRef.current = -1;
  }, [selectedIndex, currentItems, navigateToSubmenu, handleSelect, closeMenu]);

  // Pan gesture
  const panGesture = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      runOnJS(updateSelection)(e.x, e.y);
    })
    .onUpdate((e) => {
      runOnJS(updateSelection)(e.x, e.y);
    })
    .onEnd(() => {
      runOnJS(handleGestureEnd)();
    });

  // Long press to go back
  const longPressGesture = Gesture.LongPress()
    .minDuration(300)
    .onStart(() => {
      if (navigationPath.length > 0) {
        runOnJS(navigateBack)();
      }
    });

  const composedGesture = Gesture.Simultaneous(panGesture, longPressGesture);

  // Animated styles
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const menuContainerStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: menuScale.value },
    ],
    opacity: menuScale.value,
  }));

  const centerDotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: menuScale.value }],
    opacity: interpolate(menuScale.value, [0, 1], [0, 0.5]),
  }));

  // Ring style
  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: transitionProgress.value }],
    opacity: transitionProgress.value,
  }));

  const overlayColor =
    theme === "light" ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.85)";
  const centerColor = theme === "light" ? "#000" : "#FFF";
  const ringColor = theme === "light" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)";

  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <GestureDetector gesture={composedGesture}>
        <Animated.View style={[styles.overlay, overlayStyle, { backgroundColor: overlayColor }]}>
          {/* Breadcrumb */}
          <View style={[styles.breadcrumbContainer, { top: centerY - ORBIT_RADIUS - 50 }]}>
            <Breadcrumb path={navigationPath} theme={theme} />
          </View>

          {/* Menu container */}
          <Animated.View
            style={[
              styles.menuContainer,
              menuContainerStyle,
              { left: centerX, top: centerY },
            ]}
          >
            {/* Orbit ring guide */}
            <Animated.View
              style={[
                styles.orbitRing,
                ringStyle,
                {
                  width: ORBIT_RADIUS * 2,
                  height: ORBIT_RADIUS * 2,
                  borderRadius: ORBIT_RADIUS,
                  marginLeft: -ORBIT_RADIUS,
                  marginTop: -ORBIT_RADIUS,
                  borderColor: ringColor,
                },
              ]}
            />

            {/* Center dot */}
            <Animated.View
              style={[
                styles.centerDot,
                centerDotStyle,
                {
                  backgroundColor: centerColor,
                  width: CENTER_SIZE,
                  height: CENTER_SIZE,
                  borderRadius: CENTER_SIZE / 2,
                  marginLeft: -CENTER_SIZE / 2,
                  marginTop: -CENTER_SIZE / 2,
                },
              ]}
            />

            {/* Back indicator when in submenu */}
            {navigationPath.length > 0 && (
              <View style={[styles.backHint, { left: -CENTER_SIZE / 2, top: -CENTER_SIZE / 2 }]}>
                <Text style={[styles.backHintText, { color: centerColor }]}>
                  hold to go back
                </Text>
              </View>
            )}

            {/* Menu items */}
            {currentItems.map((item, index) => (
              <OrbitItem
                key={`${navigationPath.join("-")}-${item.id}`}
                item={item}
                index={index}
                total={currentItems.length}
                isSelected={selectedIndex === index}
                scale={menuScale}
                theme={theme}
              />
            ))}
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
  menuContainer: {
    position: "absolute",
  },
  orbitRing: {
    position: "absolute",
    borderWidth: 1,
  },
  centerDot: {
    position: "absolute",
  },
  backHint: {
    position: "absolute",
    width: CENTER_SIZE,
    height: CENTER_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  backHintText: {
    fontSize: 8,
    textAlign: "center",
    opacity: 0.4,
  },
  breadcrumbContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  breadcrumb: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  breadcrumbText: {
    fontSize: 12,
    fontWeight: "500",
  },
  menuItemOuter: {
    position: "absolute",
    width: ITEM_SIZE,
    height: ITEM_SIZE,
  },
  menuItemContainer: {
    width: ITEM_SIZE,
    height: ITEM_SIZE,
    borderRadius: ITEM_SIZE / 2,
    overflow: "hidden",
  },
  menuItemBlur: {
    flex: 1,
    borderRadius: ITEM_SIZE / 2,
    overflow: "hidden",
  },
  menuItemInner: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: ITEM_SIZE / 2,
  },
  menuIcon: {
    fontSize: 20,
    fontWeight: "600",
  },
  menuLabel: {
    fontSize: 9,
    fontFamily: "System",
    fontWeight: "500",
    marginTop: 2,
  },
});

export default OrbitsMenu;
