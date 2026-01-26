import React, { useEffect, useCallback, useRef } from "react";
import { StyleSheet, View, Alert, StatusBar } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useStore, Tool, EraserMode, invertPathColors } from "../../store/useStore";
import {
  loadNote,
  saveNote,
  shareNote,
} from "../../utils/fileSystem";
import { DrawingCanvas } from "../../components/Canvas/DrawingCanvas";
import { OrbitsMenu } from "../../components/UI/OrbitsMenu";
import { companionController } from "../../services/aiService";
import * as Haptics from "expo-haptics";

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  // Store
  const theme = useStore((s) => s.theme);
  const toggleTheme = useStore((s) => s.toggleTheme);
  const currentPaths = useStore((s) => s.currentPaths);
  const setCurrentPaths = useStore((s) => s.setCurrentPaths);
  const clearCurrentPaths = useStore((s) => s.clearCurrentPaths);
  const setCurrentNoteId = useStore((s) => s.setCurrentNoteId);
  const setLastOpenedNoteId = useStore((s) => s.setLastOpenedNoteId);
  const isMenuOpen = useStore((s) => s.isMenuOpen);
  const setMenuOpen = useStore((s) => s.setMenuOpen);
  const setMenuPosition = useStore((s) => s.setMenuPosition);
  const setCurrentTool = useStore((s) => s.setCurrentTool);
  const setEraserMode = useStore((s) => s.setEraserMode);
  const companionMode = useStore((s) => s.companionMode);
  const toggleCompanionMode = useStore((s) => s.toggleCompanionMode);
  const setGhostPaths = useStore((s) => s.setGhostPaths);

  // Auto-save timer
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedPathsRef = useRef<string>("");

  // Load note on mount
  useEffect(() => {
    const load = async () => {
      if (!id) return;

      const note = await loadNote(id);
      if (note) {
        setCurrentPaths(note.paths);
        // Apply theme from note if different
        if (note.theme !== theme) {
          // Don't toggle, just load the paths as-is
          // The paths are already in the correct color for the note's theme
        }
      }
      setCurrentNoteId(id);
      setLastOpenedNoteId(id);
    };

    load();

    return () => {
      // Save on unmount
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [id]);

  // Auto-save when paths change
  useEffect(() => {
    if (!id) return;

    const pathsJson = JSON.stringify(currentPaths);
    if (pathsJson === lastSavedPathsRef.current) return;

    // Debounce save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(async () => {
      await saveNote(id, currentPaths, theme);
      lastSavedPathsRef.current = pathsJson;
    }, 1000);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [currentPaths, id, theme]);

  // Companion mode setup
  useEffect(() => {
    if (companionMode) {
      companionController.start((suggestion) => {
        setGhostPaths(suggestion.ghostPaths);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      });
    } else {
      companionController.stop();
      setGhostPaths([]);
    }

    return () => {
      companionController.stop();
    };
  }, [companionMode]);

  // Handle long press to open menu
  const handleLongPress = useCallback((x: number, y: number) => {
    setMenuPosition({ x, y });
    setMenuOpen(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  }, []);

  // Handle menu close
  const handleMenuClose = useCallback(() => {
    setMenuOpen(false);
  }, []);

  // Handle tool selection
  const handleSelectTool = useCallback((tool: Tool) => {
    setCurrentTool(tool);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  // Handle eraser mode selection
  const handleSelectEraserMode = useCallback((mode: EraserMode) => {
    setCurrentTool("eraser");
    setEraserMode(mode);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  // Handle menu actions
  const handleAction = useCallback(
    async (action: string) => {
      switch (action) {
        case "close":
          // Save before closing
          if (id) {
            await saveNote(id, currentPaths, theme);
          }
          setCurrentNoteId(null);
          router.replace("/library");
          break;

        case "clear":
          Alert.alert(
            "Clear Canvas",
            "Are you sure you want to clear all drawings?",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Clear",
                style: "destructive",
                onPress: () => {
                  clearCurrentPaths();
                  Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Warning
                  );
                },
              },
            ]
          );
          break;

        case "invert":
          // Invert theme and path colors
          const invertedPaths = invertPathColors(currentPaths);
          setCurrentPaths(invertedPaths);
          toggleTheme();
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          break;

        case "share":
          if (id) {
            // Save first
            await saveNote(id, currentPaths, theme);
            const shared = await shareNote(id);
            if (shared) {
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success
              );
            }
          }
          break;

        case "fix":
          // AI Fix Text (stub)
          Alert.alert(
            "Fix Text",
            "AI text correction will analyze your handwriting and suggest improvements. Coming soon!",
            [{ text: "OK" }]
          );
          break;

        case "companion":
          toggleCompanionMode();
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          if (!companionMode) {
            Alert.alert(
              "Companion Mode",
              "AI Companion is now active. It will suggest stroke completions as you draw. Swipe right to accept suggestions.",
              [{ text: "Got it" }]
            );
          }
          break;
      }
    },
    [id, currentPaths, theme, companionMode]
  );

  // Background color based on theme
  const backgroundColor = theme === "light" ? "#FFFFFF" : "#000000";

  return (
    <View style={[styles.container, { backgroundColor }]}>
      <StatusBar
        barStyle={theme === "light" ? "dark-content" : "light-content"}
        backgroundColor={backgroundColor}
      />

      {/* Drawing Canvas */}
      <DrawingCanvas onLongPress={handleLongPress} />

      {/* Orbits Menu (overlay) */}
      {isMenuOpen && (
        <OrbitsMenu
          onClose={handleMenuClose}
          onSelectTool={handleSelectTool}
          onSelectEraserMode={handleSelectEraserMode}
          onAction={handleAction}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
