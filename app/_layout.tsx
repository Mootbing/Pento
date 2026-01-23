import { useEffect } from "react";
import { Stack } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StyleSheet } from "react-native";
import { useStore } from "../store/useStore";
import { initializeOrbitDirectory } from "../utils/fileSystem";
import "react-native-reanimated";

export default function RootLayout() {
  const theme = useStore((s) => s.theme);

  // Initialize file system on app start
  useEffect(() => {
    initializeOrbitDirectory().catch(console.error);
  }, []);

  return (
    <GestureHandlerRootView style={styles.container}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: theme === "light" ? "#FFFFFF" : "#000000",
          },
          animation: "fade",
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="library" />
        <Stack.Screen
          name="note/[id]"
          options={{
            gestureEnabled: false,
          }}
        />
      </Stack>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
