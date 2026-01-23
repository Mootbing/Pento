import { Paths, File, Directory } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { OrbitNote, DrawingPath } from "../store/useStore";

// Directory for storing .orbit files
const ORBITS_DIR_NAME = "orbits";
const ORBIT_EXTENSION = ".orbit";

// Get the orbits directory
const getOrbitsDirectory = (): Directory => {
  return new Directory(Paths.document, ORBITS_DIR_NAME);
};

// Initialize the orbits directory
export const initializeOrbitDirectory = async (): Promise<void> => {
  const orbitsDir = getOrbitsDirectory();
  if (!orbitsDir.exists) {
    orbitsDir.create();
  }
};

// Generate a file for a given ID
const getFileForNote = (id: string): File => {
  return new File(getOrbitsDirectory(), `${id}${ORBIT_EXTENSION}`);
};

// Create a new note
export const createNote = async (
  id: string,
  name?: string
): Promise<OrbitNote> => {
  await initializeOrbitDirectory();

  const note: OrbitNote = {
    id,
    name: name || `Note ${new Date().toLocaleDateString()}`,
    paths: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    theme: "light",
  };

  const file = getFileForNote(id);
  file.write(JSON.stringify(note, null, 2));

  return note;
};

// Save note (paths and metadata)
export const saveNote = async (
  id: string,
  paths: DrawingPath[],
  theme: "light" | "dark",
  name?: string
): Promise<void> => {
  await initializeOrbitDirectory();

  const file = getFileForNote(id);
  let existingNote: OrbitNote | null = null;

  try {
    if (file.exists) {
      const content = await file.text();
      existingNote = JSON.parse(content);
    }
  } catch {
    // File doesn't exist or corrupted, create new
  }

  const note: OrbitNote = {
    id,
    name: name || existingNote?.name || `Note ${new Date().toLocaleDateString()}`,
    paths,
    createdAt: existingNote?.createdAt || Date.now(),
    updatedAt: Date.now(),
    theme,
  };

  file.write(JSON.stringify(note, null, 2));
};

// Load a note by ID
export const loadNote = async (id: string): Promise<OrbitNote | null> => {
  try {
    const file = getFileForNote(id);
    if (!file.exists) return null;
    const content = await file.text();
    return JSON.parse(content) as OrbitNote;
  } catch {
    return null;
  }
};

// Delete a note
export const deleteNote = async (id: string): Promise<void> => {
  const file = getFileForNote(id);
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // File might not exist
  }
};

// List all notes, sorted by updatedAt (most recent first)
export const listNotes = async (): Promise<OrbitNote[]> => {
  await initializeOrbitDirectory();

  try {
    const orbitsDir = getOrbitsDirectory();
    if (!orbitsDir.exists) return [];

    const items = orbitsDir.list();
    const notes: OrbitNote[] = [];

    for (const item of items) {
      if (item instanceof File && item.name.endsWith(ORBIT_EXTENSION)) {
        try {
          const content = await item.text();
          const note = JSON.parse(content) as OrbitNote;
          notes.push(note);
        } catch {
          // Skip corrupted files
        }
      }
    }

    // Sort by updatedAt descending
    return notes.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
};

// Group notes by date for timeline view
export interface NoteGroup {
  title: string;
  notes: OrbitNote[];
}

export const groupNotesByDate = (notes: OrbitNote[]): NoteGroup[] => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
  const lastMonth = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

  const groups: Map<string, OrbitNote[]> = new Map();

  for (const note of notes) {
    const noteDate = new Date(note.updatedAt);
    let groupKey: string;

    if (noteDate >= today) {
      groupKey = "Today";
    } else if (noteDate >= yesterday) {
      groupKey = "Yesterday";
    } else if (noteDate >= lastWeek) {
      groupKey = "This Week";
    } else if (noteDate >= lastMonth) {
      groupKey = "This Month";
    } else {
      // Format as "Month Year"
      groupKey = noteDate.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
    }

    const existing = groups.get(groupKey) || [];
    groups.set(groupKey, [...existing, note]);
  }

  // Convert to array maintaining order
  const orderedKeys = ["Today", "Yesterday", "This Week", "This Month"];

  const result: NoteGroup[] = [];

  for (const key of orderedKeys) {
    const groupNotes = groups.get(key);
    if (groupNotes && groupNotes.length > 0) {
      result.push({ title: key, notes: groupNotes });
      groups.delete(key);
    }
  }

  // Add remaining month groups
  for (const [title, groupNotes] of groups) {
    result.push({ title, notes: groupNotes });
  }

  return result;
};

// Share a note file
export const shareNote = async (id: string): Promise<boolean> => {
  const file = getFileForNote(id);

  try {
    if (!file.exists) {
      console.warn("Note file does not exist");
      return false;
    }

    const isAvailable = await Sharing.isAvailableAsync();
    if (!isAvailable) {
      console.warn("Sharing is not available on this device");
      return false;
    }

    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle: "Share Orbit Note",
      UTI: "com.orbits.orbit",
    });

    return true;
  } catch (error) {
    console.error("Error sharing note:", error);
    return false;
  }
};

// Export note as SVG (for future use)
export const exportNoteAsSVG = (
  paths: DrawingPath[],
  width: number,
  height: number,
  backgroundColor: string
): string => {
  let svgPaths = "";

  for (const path of paths) {
    if (path.points.length === 0) continue;

    let d = `M ${path.points[0].x} ${path.points[0].y}`;
    for (let i = 1; i < path.points.length; i++) {
      d += ` L ${path.points[i].x} ${path.points[i].y}`;
    }

    const strokeColor = path.color === "black" ? "#000000" : "#FFFFFF";
    const opacity = path.tool === "pencil" ? 0.6 : 1;

    svgPaths += `<path d="${d}" stroke="${strokeColor}" stroke-width="${path.strokeWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${backgroundColor}"/>
  ${svgPaths}
</svg>`;
};

// Get file path for a note (useful for debugging)
export const getNoteFilePath = (id: string): string => {
  return getFileForNote(id).uri;
};
