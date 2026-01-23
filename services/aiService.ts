import { DrawingPath, PathPoint } from "../store/useStore";
import { exportNoteAsSVG } from "../utils/fileSystem";

// AI Service for Companion Mode
// This is a stub/structure for future GPT-4o integration

interface CanvasAnalysis {
  detectedText: string[];
  detectedShapes: string[];
  suggestedCompletions: DrawingPath[];
  confidence: number;
}

interface CompanionSuggestion {
  type: "autocomplete" | "fix" | "enhance";
  ghostPaths: DrawingPath[];
  description: string;
}

// Mock function to simulate canvas analysis
// In production, this would send SVG/image data to GPT-4o Vision
export const analyzeCanvas = async (
  paths: DrawingPath[],
  canvasWidth: number,
  canvasHeight: number
): Promise<CanvasAnalysis> => {
  // Simulate API delay
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Mock analysis result
  return {
    detectedText: ["Hello", "World"],
    detectedShapes: ["circle", "line"],
    suggestedCompletions: [],
    confidence: 0.85,
  };
};

// Mock function to suggest autocomplete paths
// In production, this would use GPT-4o to predict handwriting continuation
export const suggestAutocomplete = async (
  paths: DrawingPath[],
  lastPath: DrawingPath | null
): Promise<CompanionSuggestion | null> => {
  if (!lastPath || lastPath.points.length < 5) {
    return null;
  }

  // Simulate API delay
  await new Promise((resolve) => setTimeout(resolve, 300));

  // Mock: Generate a simple continuation of the last stroke
  const lastPoints = lastPath.points;
  const lastPoint = lastPoints[lastPoints.length - 1];
  const secondLastPoint = lastPoints[lastPoints.length - 2] || lastPoint;

  // Calculate direction vector
  const dx = lastPoint.x - secondLastPoint.x;
  const dy = lastPoint.y - secondLastPoint.y;

  // Generate ghost path continuing in same direction
  const ghostPoints: PathPoint[] = [];
  let currentX = lastPoint.x;
  let currentY = lastPoint.y;

  for (let i = 0; i < 20; i++) {
    currentX += dx * 0.5;
    currentY += dy * 0.5;
    ghostPoints.push({
      x: currentX,
      y: currentY,
      pressure: 0.5,
    });
  }

  const ghostPath: DrawingPath = {
    id: `ghost-${Date.now()}`,
    points: ghostPoints,
    color: lastPath.color,
    tool: lastPath.tool,
    strokeWidth: lastPath.strokeWidth,
    timestamp: Date.now(),
  };

  return {
    type: "autocomplete",
    ghostPaths: [ghostPath],
    description: "Continue stroke",
  };
};

// Mock function to "fix" detected text
// In production, this would use GPT-4o to recognize handwritten text
// and suggest cleaner/corrected versions
export const fixText = async (
  paths: DrawingPath[],
  canvasWidth: number,
  canvasHeight: number
): Promise<CompanionSuggestion | null> => {
  // Simulate API delay
  await new Promise((resolve) => setTimeout(resolve, 800));

  // Mock: Return null (no fix needed) or mock fixed paths
  // In production, this would:
  // 1. Send canvas as image to GPT-4o Vision
  // 2. Get recognized text
  // 3. Render corrected text as smooth paths
  // 4. Return as ghost paths for user approval

  return null;
};

// Convert paths to SVG for API submission
export const pathsToSVG = (
  paths: DrawingPath[],
  width: number,
  height: number,
  theme: "light" | "dark"
): string => {
  const backgroundColor = theme === "light" ? "#FFFFFF" : "#000000";
  return exportNoteAsSVG(paths, width, height, backgroundColor);
};

// Companion Mode Controller
export class CompanionController {
  private isActive: boolean = false;
  private analysisInterval: NodeJS.Timeout | null = null;
  private onSuggestion: ((suggestion: CompanionSuggestion) => void) | null = null;

  start(onSuggestion: (suggestion: CompanionSuggestion) => void) {
    this.isActive = true;
    this.onSuggestion = onSuggestion;
  }

  stop() {
    this.isActive = false;
    this.onSuggestion = null;
    if (this.analysisInterval) {
      clearInterval(this.analysisInterval);
      this.analysisInterval = null;
    }
  }

  // Called when user finishes a stroke
  async onStrokeComplete(paths: DrawingPath[], lastPath: DrawingPath) {
    if (!this.isActive || !this.onSuggestion) return;

    const suggestion = await suggestAutocomplete(paths, lastPath);
    if (suggestion && this.onSuggestion) {
      this.onSuggestion(suggestion);
    }
  }

  // Called when user requests text fix
  async requestTextFix(
    paths: DrawingPath[],
    width: number,
    height: number
  ): Promise<CompanionSuggestion | null> {
    return fixText(paths, width, height);
  }
}

// Singleton instance
export const companionController = new CompanionController();
