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
  EraserMode,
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
const AnimatedPath = Animated.createAnimatedComponent(Path);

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

// Check if a point is near a line segment (for stroke eraser)
const pointToSegmentDistance = (
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    // Segment is a point
    return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
  }

  // Project point onto line segment
  let t = ((px - x1) * dx + (py - y1) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));

  const projX = x1 + t * dx;
  const projY = y1 + t * dy;

  return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
};

// Check if eraser point intersects with a path
const checkPathIntersection = (
  eraserX: number,
  eraserY: number,
  eraserRadius: number,
  path: DrawingPath
): boolean => {
  const points = path.points;
  if (points.length === 0) return false;

  // Check single point
  if (points.length === 1) {
    const dist = Math.sqrt(
      (eraserX - points[0].x) ** 2 + (eraserY - points[0].y) ** 2
    );
    return dist <= eraserRadius + path.strokeWidth / 2;
  }

  // Check each segment of the path
  for (let i = 0; i < points.length - 1; i++) {
    const dist = pointToSegmentDistance(
      eraserX,
      eraserY,
      points[i].x,
      points[i].y,
      points[i + 1].x,
      points[i + 1].y
    );
    // Add path's stroke width to the hit detection
    if (dist <= eraserRadius + path.strokeWidth / 2) {
      return true;
    }
  }

  return false;
};

// Shape detection types
type DetectedShape =
  | { type: "line"; start: PathPoint; end: PathPoint }
  | { type: "rectangle"; x: number; y: number; width: number; height: number }
  | { type: "circle"; cx: number; cy: number; radius: number }
  | null;

// Detect if points form a straight line
const detectLine = (points: PathPoint[]): DetectedShape => {
  if (points.length < 2) return null;

  const start = points[0];
  const end = points[points.length - 1];

  // Calculate total path length
  let pathLength = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    pathLength += Math.sqrt(dx * dx + dy * dy);
  }

  // Calculate direct distance
  const directDist = Math.sqrt(
    (end.x - start.x) ** 2 + (end.y - start.y) ** 2
  );

  // Minimum line length
  if (directDist < 30) return null;

  // Line ratio: path length should be close to direct distance
  const lineRatio = pathLength / directDist;
  if (lineRatio > 1.15) return null; // Too much deviation from straight

  // Check max deviation from line
  let maxDeviation = 0;
  for (const point of points) {
    const dist = pointToSegmentDistance(
      point.x,
      point.y,
      start.x,
      start.y,
      end.x,
      end.y
    );
    maxDeviation = Math.max(maxDeviation, dist);
  }

  // Max deviation should be small relative to line length
  if (maxDeviation > directDist * 0.1) return null;

  return { type: "line", start, end };
};

// Detect if points form a rectangle
const detectRectangle = (points: PathPoint[]): DetectedShape => {
  if (points.length < 10) return null;

  // Get bounding box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }

  const width = maxX - minX;
  const height = maxY - minY;

  // Minimum size
  if (width < 30 || height < 30) return null;

  // Check if start and end are close (closed shape)
  const start = points[0];
  const end = points[points.length - 1];
  const closedDist = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  const perimeter = 2 * (width + height);

  // Should be roughly closed
  if (closedDist > perimeter * 0.15) return null;

  // Count points near each edge
  const edgeThreshold = Math.max(width, height) * 0.15;
  let nearTop = 0, nearBottom = 0, nearLeft = 0, nearRight = 0;

  for (const p of points) {
    if (Math.abs(p.y - minY) < edgeThreshold) nearTop++;
    if (Math.abs(p.y - maxY) < edgeThreshold) nearBottom++;
    if (Math.abs(p.x - minX) < edgeThreshold) nearLeft++;
    if (Math.abs(p.x - maxX) < edgeThreshold) nearRight++;
  }

  // Points should be distributed along edges
  const minEdgePoints = points.length * 0.15;
  if (nearTop < minEdgePoints || nearBottom < minEdgePoints ||
      nearLeft < minEdgePoints || nearRight < minEdgePoints) {
    return null;
  }

  return { type: "rectangle", x: minX, y: minY, width, height };
};

// Detect if points form a circle
const detectCircle = (points: PathPoint[]): DetectedShape => {
  if (points.length < 10) return null;

  // Calculate centroid
  let cx = 0, cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;

  // Calculate average radius and variance
  let totalRadius = 0;
  const radii: number[] = [];
  for (const p of points) {
    const r = Math.sqrt((p.x - cx) ** 2 + (p.y - cy) ** 2);
    radii.push(r);
    totalRadius += r;
  }
  const avgRadius = totalRadius / points.length;

  // Minimum size
  if (avgRadius < 15) return null;

  // Calculate variance
  let variance = 0;
  for (const r of radii) {
    variance += (r - avgRadius) ** 2;
  }
  variance /= radii.length;
  const stdDev = Math.sqrt(variance);

  // Standard deviation should be small relative to radius
  if (stdDev > avgRadius * 0.2) return null;

  // Check if closed (start and end near each other)
  const start = points[0];
  const end = points[points.length - 1];
  const closedDist = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  if (closedDist > avgRadius * 0.4) return null;

  return { type: "circle", cx, cy, radius: avgRadius };
};

// Main shape detection function
const detectShape = (points: PathPoint[]): DetectedShape => {
  // Try detecting each shape, return the best match
  const circle = detectCircle(points);
  if (circle) return circle;

  const rectangle = detectRectangle(points);
  if (rectangle) return rectangle;

  const line = detectLine(points);
  if (line) return line;

  return null;
};

// Convert detected shape to path points
const shapeToPoints = (shape: DetectedShape, numPoints: number = 50): PathPoint[] => {
  if (!shape) return [];

  switch (shape.type) {
    case "line": {
      const points: PathPoint[] = [];
      for (let i = 0; i < numPoints; i++) {
        const t = i / (numPoints - 1);
        points.push({
          x: shape.start.x + t * (shape.end.x - shape.start.x),
          y: shape.start.y + t * (shape.end.y - shape.start.y),
          pressure: 0.5,
        });
      }
      return points;
    }

    case "rectangle": {
      const { x, y, width, height } = shape;
      const points: PathPoint[] = [];
      const perimeter = 2 * (width + height);
      const pointsPerSide = {
        top: Math.floor((width / perimeter) * numPoints),
        right: Math.floor((height / perimeter) * numPoints),
        bottom: Math.floor((width / perimeter) * numPoints),
        left: numPoints - Math.floor((width / perimeter) * numPoints) * 2 - Math.floor((height / perimeter) * numPoints),
      };

      // Top edge
      for (let i = 0; i < pointsPerSide.top; i++) {
        const t = i / pointsPerSide.top;
        points.push({ x: x + t * width, y, pressure: 0.5 });
      }
      // Right edge
      for (let i = 0; i < pointsPerSide.right; i++) {
        const t = i / pointsPerSide.right;
        points.push({ x: x + width, y: y + t * height, pressure: 0.5 });
      }
      // Bottom edge
      for (let i = 0; i < pointsPerSide.bottom; i++) {
        const t = i / pointsPerSide.bottom;
        points.push({ x: x + width - t * width, y: y + height, pressure: 0.5 });
      }
      // Left edge (back to start)
      for (let i = 0; i <= pointsPerSide.left; i++) {
        const t = i / pointsPerSide.left;
        points.push({ x, y: y + height - t * height, pressure: 0.5 });
      }
      return points;
    }

    case "circle": {
      const { cx, cy, radius } = shape;
      const points: PathPoint[] = [];
      for (let i = 0; i <= numPoints; i++) {
        const angle = (i / numPoints) * 2 * Math.PI - Math.PI / 2; // Start from top
        points.push({
          x: cx + radius * Math.cos(angle),
          y: cy + radius * Math.sin(angle),
          pressure: 0.5,
        });
      }
      return points;
    }
  }

  return [];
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
  const removePathsById = useStore((s) => s.removePathsById);
  const isMenuOpen = useStore((s) => s.isMenuOpen);
  const companionMode = useStore((s) => s.companionMode);
  const setGhostPaths = useStore((s) => s.setGhostPaths);
  const acceptGhostPaths = useStore((s) => s.acceptGhostPaths);
  const setCurrentTool = useStore((s) => s.setCurrentTool);
  const eraserMode = useStore((s) => s.eraserMode);

  // Current stroke state
  const [currentStroke, setCurrentStroke] = useState<PathPoint[]>([]);
  const [pendingStroke, setPendingStroke] = useState<PathPoint[] | null>(null);
  const isDrawing = useRef(false);

  // Eraser cursor position (for showing eraser boundary)
  const [eraserCursor, setEraserCursor] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });

  // Long press animation state
  const [chargingPosition, setChargingPosition] = useState({ x: 0, y: 0 });
  const [isCharging, setIsCharging] = useState(false);
  const chargingProgress = useSharedValue(0);
  const longPressTriggered = useRef(false);
  const startPosition = useRef({ x: 0, y: 0 });

  // Shape detection state
  const hasDrawnRef = useRef(false); // Track if user has drawn (moved beyond threshold)
  const pauseStartPosition = useRef({ x: 0, y: 0 }); // Track pause start position
  const [morphingShape, setMorphingShape] = useState<DetectedShape>(null);
  const morphProgress = useSharedValue(0);
  const currentStrokeRef = useRef<PathPoint[]>([]);

  // Apple Pencil double tap detection
  const lastPencilTap = useRef<number>(0);
  const DOUBLE_TAP_THRESHOLD = 300;

  // Refs for current values
  const currentToolRef = useRef(currentTool);
  const themeRef = useRef(theme);
  const isMenuOpenRef = useRef(isMenuOpen);
  const companionModeRef = useRef(companionMode);
  const currentPathsRef = useRef(currentPaths);
  const eraserModeRef = useRef(eraserMode);

  // Track paths to erase during stroke eraser mode
  const pathsToEraseRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    eraserModeRef.current = eraserMode;
  }, [eraserMode]);

  // Keep currentStrokeRef in sync
  useEffect(() => {
    currentStrokeRef.current = currentStroke;
  }, [currentStroke]);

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

  // Handle shape morphing
  const triggerShapeMorph = useCallback(() => {
    const stroke = currentStrokeRef.current;
    if (stroke.length < 5) return false;

    // Only detect shapes when using pen or pencil
    if (currentToolRef.current !== "pen" && currentToolRef.current !== "pencil") {
      return false;
    }

    const detected = detectShape(stroke);
    if (!detected) return false;

    // Start morph animation
    setMorphingShape(detected);
    longPressTriggered.current = true;
    isDrawing.current = false;
    setIsCharging(false);

    // Animate morph progress
    morphProgress.value = 0;
    morphProgress.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) }, (finished) => {
      if (finished) {
        runOnJS(finalizeMorphedShape)(detected);
      }
    });

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    return true;
  }, [morphProgress]);

  // Finalize morphed shape as a path
  const finalizeMorphedShape = useCallback((shape: DetectedShape) => {
    if (!shape) return;

    const shapePoints = shapeToPoints(shape);
    const avgPressure = currentStrokeRef.current.reduce((sum, p) => sum + (p.pressure || 0.5), 0) / currentStrokeRef.current.length;

    const newPath: DrawingPath = {
      id: `path-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      points: shapePoints,
      color: getInkColor(themeRef.current, currentToolRef.current),
      tool: currentToolRef.current,
      strokeWidth: getStrokeWidth(currentToolRef.current, avgPressure),
      timestamp: Date.now(),
      shapeType: shape.type,
    };

    addPath(newPath);
    setCurrentStroke([]);
    setMorphingShape(null);

    if (companionModeRef.current) {
      companionController.onStrokeComplete(currentPathsRef.current, newPath);
    }
  }, [addPath]);

  // Trigger long press - either open menu or detect shape
  const triggerLongPress = useCallback(
    (x: number, y: number) => {
      // If user has drawn, try to detect and morph a shape
      if (hasDrawnRef.current && currentStrokeRef.current.length >= 5) {
        const shaped = triggerShapeMorph();
        if (shaped) return; // Shape detected and morphing
      }

      // Otherwise, open the menu (original behavior)
      longPressTriggered.current = true;
      isDrawing.current = false;
      setCurrentStroke([]);
      setIsCharging(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      onLongPress(x, y);
    },
    [onLongPress, triggerShapeMorph]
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
      pauseStartPosition.current = { x, y };
      isDrawing.current = true;
      pathsToEraseRef.current.clear();
      hasDrawnRef.current = false;
      setMorphingShape(null);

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

      // Check distance from start position (for initial long press menu)
      const dxStart = x - startPosition.current.x;
      const dyStart = y - startPosition.current.y;
      const distanceFromStart = Math.sqrt(dxStart * dxStart + dyStart * dyStart);

      // Check distance from pause position (for shape detection)
      const dxPause = x - pauseStartPosition.current.x;
      const dyPause = y - pauseStartPosition.current.y;
      const distanceFromPause = Math.sqrt(dxPause * dxPause + dyPause * dyPause);

      if (distanceFromStart > LONG_PRESS_MOVE_THRESHOLD) {
        // User has started drawing
        if (!hasDrawnRef.current) {
          hasDrawnRef.current = true;
        }
        cancelCharging();
      }

      // If user has drawn and is now pausing (not moving much from last position)
      if (hasDrawnRef.current && distanceFromPause > LONG_PRESS_MOVE_THRESHOLD) {
        // User is still drawing, update pause position
        pauseStartPosition.current = { x, y };
        cancelCharging();

        // Only restart charging for pen/pencil (not eraser)
        if (currentToolRef.current === "pen" || currentToolRef.current === "pencil") {
          // Restart charging at current position for shape detection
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
              if (finished && !longPressTriggered.current && isDrawing.current) {
                runOnJS(triggerLongPress)(x, y);
              }
            }
          );
        }
      }

      // Update eraser cursor position
      if (currentToolRef.current === "eraser") {
        setEraserCursor({ x, y, visible: true });

        // Stroke eraser: check for path intersections
        if (eraserModeRef.current === "stroke") {
          const eraserRadius = getStrokeWidth("eraser", pressure || 0.5) / 2;

          // Check each path for intersection
          currentPathsRef.current.forEach((path) => {
            // Skip eraser paths - they're just "covering" not actual content
            if (path.tool === "eraser") return;

            if (checkPathIntersection(x, y, eraserRadius, path)) {
              pathsToEraseRef.current.add(path.id);
            }
          });

          // Immediately remove intersecting paths for responsive feel
          if (pathsToEraseRef.current.size > 0) {
            const idsToRemove = Array.from(pathsToEraseRef.current);
            removePathsById(idsToRemove);
            pathsToEraseRef.current.clear();
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        }
      }

      // Only add to current stroke if not in stroke eraser mode
      if (!(currentToolRef.current === "eraser" && eraserModeRef.current === "stroke")) {
        setCurrentStroke((prev) => [...prev, { x, y, pressure: pressure || 0.5 }]);
      }
    },
    [cancelCharging, removePathsById, chargingProgress, triggerLongPress]
  );

  const handleTouchEnd = useCallback(() => {
    cancelCharging();

    // Hide eraser cursor
    setEraserCursor((prev) => ({ ...prev, visible: false }));

    // Stroke eraser doesn't create visible paths - just clears the stroke
    const isStrokeEraser =
      currentToolRef.current === "eraser" && eraserModeRef.current === "stroke";

    if (!longPressTriggered.current && !isMenuOpenRef.current && isDrawing.current) {
      if (!isStrokeEraser) {
        setCurrentStroke((prev) => {
          if (prev.length > 0) {
            setPendingStroke([...prev]);
          }
          return [];
        });
      } else {
        setCurrentStroke([]);
      }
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

  // Compute morphing shape path
  const morphingShapePath = useMemo(() => {
    if (!morphingShape) return "";
    const shapePoints = shapeToPoints(morphingShape);
    return pointsToSvgPath(shapePoints);
  }, [morphingShape]);

  // Animated props for morphing
  const morphingOriginalProps = useAnimatedProps(() => ({
    opacity: interpolate(morphProgress.value, [0, 0.5], [currentStrokeOpacity, 0]),
  }));
  const morphingShapeProps = useAnimatedProps(() => ({
    opacity: interpolate(morphProgress.value, [0.3, 1], [0, currentStrokeOpacity]),
  }));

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
              {currentStroke.length > 0 && !morphingShape && (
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

              {/* Morphing animation - original stroke fading out */}
              {morphingShape && currentStroke.length > 0 && (
                <AnimatedPath
                  d={currentStrokePath}
                  stroke={currentStrokeColor}
                  strokeWidth={currentStrokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  animatedProps={morphingOriginalProps}
                />
              )}

              {/* Morphing animation - perfect shape fading in */}
              {morphingShape && morphingShapePath && (
                <AnimatedPath
                  d={morphingShapePath}
                  stroke={currentStrokeColor}
                  strokeWidth={currentStrokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  animatedProps={morphingShapeProps}
                />
              )}

              {/* Eraser cursor indicator */}
              {eraserCursor.visible && currentTool === "eraser" && (
                <Circle
                  cx={eraserCursor.x}
                  cy={eraserCursor.y}
                  r={currentStrokeWidth / 2}
                  stroke={foregroundColor}
                  strokeWidth={1}
                  fill="none"
                  opacity={0.5}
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
