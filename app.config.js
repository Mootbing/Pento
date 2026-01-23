export default {
  expo: {
    name: "Orbits",
    slug: "orbits",
    version: "1.0.0",
    orientation: "portrait",
    userInterfaceStyle: "automatic",
    scheme: "orbits",
    assetBundlePatterns: ["**/*"],
    ios: {
      supportsTablet: true,
      bundleIdentifier: "com.orbits.notes",
      infoPlist: {
        // Enable file sharing - exposes Documents folder in Files app
        UIFileSharingEnabled: true,
        // Allow in-place document editing
        LSSupportsOpeningDocumentsInPlace: true,
        // Register .orbit file type
        CFBundleDocumentTypes: [
          {
            CFBundleTypeName: "Orbit Note",
            CFBundleTypeRole: "Editor",
            LSHandlerRank: "Owner",
            LSItemContentTypes: ["com.orbits.orbit"],
          },
        ],
        UTExportedTypeDeclarations: [
          {
            UTTypeIdentifier: "com.orbits.orbit",
            UTTypeDescription: "Orbit Note File",
            UTTypeConformsTo: ["public.data", "public.json"],
            UTTypeTagSpecification: {
              "public.filename-extension": ["orbit"],
              "public.mime-type": ["application/json"],
            },
          },
        ],
      },
    },
    android: {
      package: "com.orbits.notes",
      // Allow external storage access
      permissions: [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
    },
    plugins: [
      [
        "expo-document-picker",
        {
          iCloudContainerEnvironment: "Production",
        },
      ],
    ],
    extra: {
      eas: {
        projectId: "your-project-id",
      },
    },
  },
};
