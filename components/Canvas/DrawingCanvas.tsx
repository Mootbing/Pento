import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path, G, Circle } from "react-native-svg";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useSharedValue,
  useAnimatedProps,
  withTiming,
  Easing,
  cancelAnimation,
  interpolate,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import {
  useStore,
  DrawingPath,
  PathPoint,
  getInkColor,
  Tool,
} from "../../store/useStore";
import { companionController } from "../../services/aiService";

// Constants
const PEN_BASE_WIDTH = 2;
const PENCIL_BASE_WIDTH = 4;
const ERASER_BASE_WIDTH = 24;
const PRESSURE_MULTIPLIER = 2.5;
const LONG_PRESS_DURATION = 400;
const LONG_PRESS_MOVE_THRESHOLD = 10;
const CHARGING_RING_RADIUS = 40;
const CHARGING_RING_STROKE = 2;

// Animated SVG components
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface DrawingCanvasProps {
  onLongPress: (x: number, y: number) => void;
  onPencilDoubleTap?: () => void;
}

// Convert points to SVG path data
const pointsToSvgPath = (points: PathPoint[]): string => {
  if (points.length === 0) return "";

  let d = `M ${points[0].x} ${points[0].y}`;

  if (points.length === 1) {
    d += ` L ${points[0].x + 0.5} ${points[0].y + 0.5}`;
    return d;
  }

  if (points.length === 2) {
    d += ` L ${points[1].x} ${points[1].y}`;
    return d;
  }

  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i].x + points[i + 1].x) / 2;
    const yc = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y} ${xc} ${yc}`;
  }

  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;

  return d;
};

const getStrokeWidth = (tool: Tool, pressure: number = 0.5): number => {
  const baseWidth =
    tool === "pen"
      ? PEN_BASE_WIDTH
      : tool === "pencil"
      ? PENCIL_BASE_WIDTH
      : ERASER_BASE_WIDTH;
  const pressureFactor = 0.5 + pressure * PRESSURE_MULTIPLIER;
  return baseWidth * pressureFactor;
};

// Rendered path component
const RenderedPath = React.memo(function RenderedPath({
  pathData,
  isGhost = false,
  backgroundColor,
}: {
  pathData: DrawingPath;
  isGhost?: boolean;
  backgroundColor: string;
}) {
  const svgPath = useMemo(
    () => pointsToSvgPath(pathData.points),
    [pathData.points]
  );

  const strokeColor =
    pathData.tool === "eraser"
      ? backgroundColor
      : pathData.color === "black"
      ? "#000000"
      : "#FFFFFF";

  const opacity = isGhost ? 0.3 : pathData.tool === "pencil" ? 0.6 : 1;

  return (
    <Path
      d={svgPath}
      stroke={strokeColor}
      strokeWidth={pathData.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      opacity={opacity}
    />
  );
});

// Charging ring component for long press animation
const ChargingRing = React.memo(function ChargingRing({
  x,
  y,
  progress,
  color,
  visible,
}: {
  x: number;
  y: number;
  progress: Animated.SharedValue<number>;
  color: string;
  visible: boolean;
}) {
  const circumference = 2 * Math.PI * CHARGING_RING_RADIUS;

  const animatedProps = useAnimatedProps(() => {
    const strokeDashoffset = circumference * (1 - progress.value);
    return {
      strokeDashoffset,
      opacity: visible ? interpolate(progress.value, [0, 0.1, 1], [0, 1, 1]) : 0,
    };
  });

  const animatedInnerProps = useAnimatedProps(() => {
    return {
      r: interpolate(progress.value, [0, 1], [0, 20]),
      opacity: visible ? interpolate(progress.value, [0.8, 1], [0, 0.15]) : 0,
    };
  });

  if (!visible && progress.value === 0) return null;

  return (
    <G>
      {/* Inner fill circle */}
      <AnimatedCircle
        cx={x}
        cy={y}
        fill={color}
        animatedProps={animatedInnerProps}
      />
      {/* Outer progress ring */}
      <AnimatedCircle
        cx={x}
        cy={y}
        r={CHARGING_RING_RADIUS}
        stroke={color}
        strokeWidth={CHARGING_RING_STROKE}
        fill="none"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeLinecap="round"
        rotation={-90}
        origin={`${x}, ${y}`}
        animatedProps={animatedProps}
      />
    </G>
  );
});

export const DrawingCanvas: React.FC<DrawingCanvasProps> = ({
  onLongPress,
  onPencilDoubleTap,
}) => {
  const { width, height } = useWindowDimensions();

  // Store state
  const currentTool = useStore((s) => s.currentTool);
  const theme = useStore((s) => s.theme);
  const currentPaths = useStore((s) => s.currentPaths);
  const ghostPaths = useStore((s) => s.ghostPaths);
  const addPath = useStore((s) => s.addPath);
  const isMenuOpen = useStore((s) => s.isMenuOpen);
  const companionMode = useStore((s) => s.companionMode);
  const setGhostPaths = useStore((s) => s.setGhostPaths);
  const acceptGhostPaths = useStore((s) => s.acceptGhostPaths);
  const setCurrentTool = useStore((s) => s.setCurrentTool);

  // Current stroke state
  const [currentStroke, setCurrentStroke] = useState<PathPoint[]>([]);
  const [pendingStroke, setPendingStroke] = useState<PathPoint[] | null>(null);
  const isDrawing = useRef(false);

  // Long press animation state
  const [chargingPosition, setChargingPosition] = useState({ x: 0, y: 0 });
  const [isCharging, setIsCharging] = useState(false);
  const chargingProgress = useSharedValue(0);
  const longPressTriggered = useRef(false);
  const startPosition = useRef({ x: 0, y: 0 });

  // Apple Pencil double tap detection
  const lastPencilTap = useRef<number>(0);
  const DOUBLE_TAP_THRESHOLD = 300;

  // Refs for current values
  const currentToolRef = useRef(currentTool);
  const themeRef = useRef(theme);
  const isMenuOpenRef = useRef(isMenuOpen);
  const companionModeRef = useRef(companionMode);
  const currentPathsRef = useRef(currentPaths);

  useEffect(() => {
    currentToolRef.current = currentTool;
  }, [currentTool]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    isMenuOpenRef.current = isMenuOpen;
  }, [isMenuOpen]);

  useEffect(() => {
    companionModeRef.current = companionMode;
  }, [companionMode]);

  useEffect(() => {
    currentPathsRef.current = currentPaths;
  }, [currentPaths]);

  // Effect to finalize stroke
  useEffect(() => {
    if (pendingStroke && pendingStroke.length > 0) {
      const points = pendingStroke;
      const avgPressure =
        points.reduce((sum, p) => sum + (p.pressure || 0.5), 0) / points.length;

      const newPath: DrawingPath = {
        id: `path-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        points: [...points],
        color: getInkColor(themeRef.current, currentToolRef.current),
        tool: currentToolRef.current,
        strokeWidth: getStrokeWidth(currentToolRef.current, avgPressure),
        timestamp: Date.now(),
      };

      addPath(newPath);

      if (companionModeRef.current) {
        companionController.onStrokeComplete(currentPathsRef.current, newPath);
      }

      setPendingStroke(null);
    }
  }, [pendingStroke, addPath]);

  // Cancel charging animation
  const cancelCharging = useCallback(() => {
    cancelAnimation(chargingProgress);
    chargingProgress.value = withTiming(0, { duration: 100 });
    setIsCharging(false);
  }, [chargingProgress]);

  // Trigger long press
  const triggerLongPress = useCallback(
    (x: number, y: number) => {
      longPressTriggered.current = true;
      isDrawing.current = false;
      setCurrentStroke([]);
      setIsCharging(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      onLongPress(x, y);
    },
    [onLongPress]
  );

  // Handle Apple Pencil double tap - cycles through tools
  const handlePencilDoubleTap = useCallback(() => {
    if (onPencilDoubleTap) {
      onPencilDoubleTap();
    } else {
      // Default behavior: cycle pen -> pencil -> eraser -> pen
      const tools: Tool[] = ["pen", "pencil", "eraser"];
      const currentIndex = tools.indexOf(currentToolRef.current);
      const nextIndex = (currentIndex + 1) % tools.length;
      setCurrentTool(tools[nextIndex]);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, [onPencilDoubleTap, setCurrentTool]);

  const handleTouchStart = useCallback(
    (x: number, y: number, pressure?: number, isStylus?: boolean) => {
      if (isMenuOpenRef.current) return;

      // Check for Apple Pencil double tap
      if (isStylus) {
        const now = Date.now();
        if (now - lastPencilTap.current < DOUBLE_TAP_THRESHOLD) {
          // Double tap detected
          handlePencilDoubleTap();
          lastPencilTap.current = 0;
          return;
        }
        lastPencilTap.current = now;
      }

      // Clear ghost paths
      if (ghostPaths.length > 0) {
        setGhostPaths([]);
      }

      longPressTriggered.current = false;
      startPosition.current = { x, y };
      isDrawing.current = true;

      // Start charging animation
      setChargingPosition({ x, y });
      setIsCharging(true);
      chargingProgress.value = 0;
      chargingProgress.value = withTiming(
        1,
        {
          duration: LONG_PRESS_DURATION,
          easing: Easing.out(Easing.cubic),
        },
        (finished) => {
          if (finished && !longPressTriggered.current) {
            runOnJS(triggerLongPress)(x, y);
          }
        }
      );

      // Light haptic at start
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      // Start stroke
      setCurrentStroke([{ x, y, pressure: pressure || 0.5 }]);
    },
    [
      ghostPaths.length,
      setGhostPaths,
      chargingProgress,
      triggerLongPress,
      handlePencilDoubleTap,
    ]
  );

  const handleTouchMove = useCallback(
    (x: number, y: number, pressure?: number) => {
      if (longPressTriggered.current || isMenuOpenRef.current || !isDrawing.current) {
        return;
      }

      const dx = x - startPosition.current.x;
      const dy = y - startPosition.current.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > LONG_PRESS_MOVE_THRESHOLD) {
        cancelCharging();
      }

      setCurrentStroke((prev) => [...prev, { x, y, pressure: pressure || 0.5 }]);
    },
    [cancelCharging]
  );

  const handleTouchEnd = useCallback(() => {
    cancelCharging();

    if (!longPressTriggered.current && !isMenuOpenRef.current && isDrawing.current) {
      setCurrentStroke((prev) => {
        if (prev.length > 0) {
          setPendingStroke([...prev]);
        }
        return [];
      });
    } else {
      setCurrentStroke([]);
    }

    isDrawing.current = false;
  }, [cancelCharging]);

  // Drawing gesture
  const drawGesture = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      const pressure = (e as any).pressure || 0.5;
      const isStylus = (e as any).pointerType === "pen" || (e as any).stylusData != null;
      runOnJS(handleTouchStart)(e.x, e.y, pressure, isStylus);
    })
    .onUpdate((e) => {
      const pressure = (e as any).pressure || 0.5;
      runOnJS(handleTouchMove)(e.x, e.y, pressure);
    })
    .onEnd(() => {
      runOnJS(handleTouchEnd)();
    })
    .onFinalize(() => {
      runOnJS(cancelCharging)();
    });

  // Accept ghost paths gesture
  const acceptGhostGesture = Gesture.Fling()
    .direction(1)
    .onEnd(() => {
      if (ghostPaths.length > 0) {
        runOnJS(acceptGhostPaths)();
      }
    });

  const composedGesture = Gesture.Race(drawGesture, acceptGhostGesture);

  // Colors
  const backgroundColor = theme === "light" ? "#FFFFFF" : "#000000";
  const foregroundColor = theme === "light" ? "#000000" : "#FFFFFF";
  const currentStrokeColor =
    currentTool === "eraser"
      ? backgroundColor
      : getInkColor(theme, currentTool) === "black"
      ? "#000000"
      : "#FFFFFF";
  const currentStrokeWidth = getStrokeWidth(
    currentTool,
    currentStroke[0]?.pressure || 0.5
  );
  const currentStrokeOpacity = currentTool === "pencil" ? 0.6 : 1;

  const currentStrokePath = useMemo(
    () => pointsToSvgPath(currentStroke),
    [currentStroke]
  );

  return (
    <GestureHandlerRootView style={styles.container}>
      <GestureDetector gesture={composedGesture}>
        <View style={[styles.canvasContainer, { backgroundColor }]}>
          <Svg width={width} height={height} style={styles.svg}>
            <G>
              {/* Completed paths */}
              {currentPaths.map((pathData) => (
                <RenderedPath
                  key={pathData.id}
                  pathData={pathData}
                  backgroundColor={backgroundColor}
                />
              ))}

              {/* Ghost paths */}
              {ghostPaths.map((pathData) => (
                <RenderedPath
                  key={`ghost-${pathData.id}`}
                  pathData={pathData}
                  isGhost
                  backgroundColor={backgroundColor}
                />
              ))}

              {/* Current stroke */}
              {currentStroke.length > 0 && (
                <Path
                  d={currentStrokePath}
                  stroke={currentStrokeColor}
                  strokeWidth={currentStrokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity={currentStrokeOpacity}
                />
              )}

              {/* Charging ring for long press */}
              <ChargingRing
                x={chargingPosition.x}
                y={chargingPosition.y}
                progress={chargingProgress}
                color={foregroundColor}
                visible={isCharging}
              />
            </G>
          </Svg>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  canvasContainer: {
    flex: 1,
  },
  svg: {
    flex: 1,
  },
});

export default DrawingCanvas;
