import React, { useEffect, useState, useCallback } from "react";
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Alert,
  StatusBar,
  Pressable,
} from "react-native";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { useStore, OrbitNote } from "../store/useStore";
import {
  listNotes,
  groupNotesByDate,
  NoteGroup,
  createNote,
  deleteNote,
} from "../utils/fileSystem";
import { generateUUID } from "../utils/uuid";
import * as Haptics from "expo-haptics";

// Note card component
const NoteCard: React.FC<{
  note: OrbitNote;
  theme: "light" | "dark";
  onPress: () => void;
  onLongPress: () => void;
}> = ({ note, theme, onPress, onLongPress }) => {
  const textColor = theme === "light" ? "#000000" : "#FFFFFF";
  const borderColor = theme === "light" ? "#00000015" : "#FFFFFF15";

  const formattedTime = new Date(note.updatedAt).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  const pathCount = note.paths.length;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.noteCard,
        {
          borderColor,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {/* Preview placeholder - could render mini canvas */}
      <View
        style={[
          styles.notePreview,
          {
            backgroundColor:
              note.theme === "light" ? "#FAFAFA" : "#0A0A0A",
            borderColor,
          },
        ]}
      >
        {pathCount > 0 ? (
          <Text
            style={[
              styles.pathCountText,
              { color: note.theme === "light" ? "#999" : "#666" },
            ]}
          >
            {pathCount} stroke{pathCount !== 1 ? "s" : ""}
          </Text>
        ) : (
          <Text
            style={[
              styles.emptyText,
              { color: note.theme === "light" ? "#CCC" : "#333" },
            ]}
          >
            Empty
          </Text>
        )}
      </View>

      <View style={styles.noteInfo}>
        <Text style={[styles.noteName, { color: textColor }]} numberOfLines={1}>
          {note.name}
        </Text>
        <Text style={[styles.noteTime, { color: textColor, opacity: 0.5 }]}>
          {formattedTime}
        </Text>
      </View>
    </Pressable>
  );
};

// Section header component
const SectionHeader: React.FC<{
  title: string;
  theme: "light" | "dark";
}> = ({ title, theme }) => {
  const textColor = theme === "light" ? "#000000" : "#FFFFFF";

  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: textColor }]}>{title}</Text>
    </View>
  );
};

export default function LibraryScreen() {
  const router = useRouter();
  const theme = useStore((s) => s.theme);
  const setCurrentNoteId = useStore((s) => s.setCurrentNoteId);
  const setLastOpenedNoteId = useStore((s) => s.setLastOpenedNoteId);
  const setCurrentPaths = useStore((s) => s.setCurrentPaths);

  const [noteGroups, setNoteGroups] = useState<NoteGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Load notes
  const loadNotes = useCallback(async () => {
    try {
      const notes = await listNotes();
      const groups = groupNotesByDate(notes);
      setNoteGroups(groups);
    } catch (error) {
      console.error("Error loading notes:", error);
    }
  }, []);

  // Initial load
  useEffect(() => {
    const init = async () => {
      await loadNotes();
      setIsLoading(false);
    };
    init();
  }, []);

  // Refresh when screen comes into focus
  useFocusEffect(
    useCallback(() => {
      loadNotes();
    }, [loadNotes])
  );

  // Pull to refresh
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadNotes();
    setIsRefreshing(false);
  }, [loadNotes]);

  // Create new note
  const handleCreateNote = useCallback(async () => {
    const newId = generateUUID();
    await createNote(newId, "Untitled");
    setCurrentNoteId(newId);
    setLastOpenedNoteId(newId);
    setCurrentPaths([]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push(`/note/${newId}`);
  }, []);

  // Open note
  const handleOpenNote = useCallback((note: OrbitNote) => {
    setCurrentNoteId(note.id);
    setLastOpenedNoteId(note.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/note/${note.id}`);
  }, []);

  // Delete note
  const handleDeleteNote = useCallback(
    (note: OrbitNote) => {
      Alert.alert("Delete Note", `Are you sure you want to delete "${note.name}"?`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            await deleteNote(note.id);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            await loadNotes();
          },
        },
      ]);
    },
    [loadNotes]
  );

  // Theme colors
  const backgroundColor = theme === "light" ? "#FFFFFF" : "#000000";
  const textColor = theme === "light" ? "#000000" : "#FFFFFF";

  // Flatten data for FlatList with section headers
  type ListItem =
    | { type: "header"; title: string; key: string }
    | { type: "note"; note: OrbitNote; key: string };

  const flatData: ListItem[] = [];
  for (const group of noteGroups) {
    flatData.push({ type: "header", title: group.title, key: `header-${group.title}` });
    for (const note of group.notes) {
      flatData.push({ type: "note", note, key: `note-${note.id}` });
    }
  }

  const renderItem = ({ item }: { item: ListItem }) => {
    if (item.type === "header") {
      return <SectionHeader title={item.title} theme={theme} />;
    }
    return (
      <NoteCard
        note={item.note}
        theme={theme}
        onPress={() => handleOpenNote(item.note)}
        onLongPress={() => handleDeleteNote(item.note)}
      />
    );
  };

  // Empty state
  const EmptyState = () => (
    <View style={styles.emptyState}>
      <Text style={[styles.emptyStateText, { color: textColor }]}>
        No notes yet
      </Text>
      <Text style={[styles.emptyStateSubtext, { color: textColor, opacity: 0.5 }]}>
        Tap the + button to create your first note
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor }]}>
      <StatusBar
        barStyle={theme === "light" ? "dark-content" : "light-content"}
        backgroundColor={backgroundColor}
      />

      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: textColor }]}>Library</Text>
      </View>

      {/* Notes list */}
      <FlatList
        data={flatData}
        renderItem={renderItem}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={textColor}
          />
        }
        ListEmptyComponent={!isLoading ? EmptyState : null}
      />

      {/* New note FAB */}
      <TouchableOpacity
        style={[
          styles.fab,
          {
            backgroundColor: textColor,
          },
        ]}
        onPress={handleCreateNote}
        activeOpacity={0.8}
      >
        <Text
          style={[
            styles.fabText,
            { color: backgroundColor },
          ]}
        >
          +
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 60,
    paddingHorizontal: 24,
    paddingBottom: 20,
  },
  headerTitle: {
    fontSize: 34,
    fontWeight: "300",
    fontFamily: "System",
    letterSpacing: -0.5,
  },
  listContent: {
    paddingHorizontal: 24,
    paddingBottom: 100,
  },
  sectionHeader: {
    paddingTop: 24,
    paddingBottom: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    fontFamily: "System",
    textTransform: "uppercase",
    letterSpacing: 1,
    opacity: 0.5,
  },
  noteCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  notePreview: {
    width: 48,
    height: 48,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pathCountText: {
    fontSize: 10,
    fontFamily: "System",
  },
  emptyText: {
    fontSize: 10,
    fontFamily: "System",
    fontStyle: "italic",
  },
  noteInfo: {
    flex: 1,
    marginLeft: 16,
  },
  noteName: {
    fontSize: 17,
    fontWeight: "400",
    fontFamily: "System",
    marginBottom: 2,
  },
  noteTime: {
    fontSize: 13,
    fontFamily: "System",
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 100,
  },
  emptyStateText: {
    fontSize: 20,
    fontWeight: "300",
    fontFamily: "System",
    marginBottom: 8,
  },
  emptyStateSubtext: {
    fontSize: 14,
    fontFamily: "System",
    textAlign: "center",
  },
  fab: {
    position: "absolute",
    bottom: 40,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  fabText: {
    fontSize: 32,
    fontWeight: "200",
    marginTop: -2,
  },
});
