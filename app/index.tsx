import { useEffect, useState } from "react";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { Redirect } from "expo-router";
import { useStore } from "../store/useStore";
import { listNotes, createNote, initializeOrbitDirectory } from "../utils/fileSystem";
import { generateUUID } from "../utils/uuid";

export default function Index() {
  const [isLoading, setIsLoading] = useState(true);
  const [redirectPath, setRedirectPath] = useState<string | null>(null);

  const lastOpenedNoteId = useStore((s) => s.lastOpenedNoteId);
  const setLastOpenedNoteId = useStore((s) => s.setLastOpenedNoteId);
  const setCurrentNoteId = useStore((s) => s.setCurrentNoteId);
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    const initialize = async () => {
      try {
        // Initialize the orbits directory
        await initializeOrbitDirectory();

        // Check if we have a last opened note
        if (lastOpenedNoteId) {
          const notes = await listNotes();
          const noteExists = notes.some((n) => n.id === lastOpenedNoteId);

          if (noteExists) {
            setCurrentNoteId(lastOpenedNoteId);
            setRedirectPath(`/note/${lastOpenedNoteId}`);
            setIsLoading(false);
            return;
          }
        }

        // Check if any notes exist
        const notes = await listNotes();

        if (notes.length > 0) {
          // Open the most recent note
          const mostRecent = notes[0];
          setLastOpenedNoteId(mostRecent.id);
          setCurrentNoteId(mostRecent.id);
          setRedirectPath(`/note/${mostRecent.id}`);
        } else {
          // Create a new note
          const newId = generateUUID();
          await createNote(newId, "Untitled");
          setLastOpenedNoteId(newId);
          setCurrentNoteId(newId);
          setRedirectPath(`/note/${newId}`);
        }
      } catch (error) {
        console.error("Initialization error:", error);
        // Fallback: create new note
        const newId = generateUUID();
        try {
          await createNote(newId, "Untitled");
          setLastOpenedNoteId(newId);
          setCurrentNoteId(newId);
          setRedirectPath(`/note/${newId}`);
        } catch {
          // If even that fails, go to library
          setRedirectPath("/library");
        }
      }

      setIsLoading(false);
    };

    initialize();
  }, []);

  // Show loading spinner while initializing
  if (isLoading) {
    const bgColor = theme === "light" ? "#FFFFFF" : "#000000";
    const spinnerColor = theme === "light" ? "#000000" : "#FFFFFF";

    return (
      <View style={[styles.container, { backgroundColor: bgColor }]}>
        <ActivityIndicator size="small" color={spinnerColor} />
      </View>
    );
  }

  // Redirect to appropriate screen
  if (redirectPath) {
    return <Redirect href={redirectPath as any} />;
  }

  // Fallback (should not reach here)
  return <Redirect href="/library" />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
