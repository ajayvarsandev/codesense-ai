let appPromise;

export default async (req, res) => {
  try {
    if (!appPromise) {
      appPromise = import("../build/server.js").then(({ default: createApp }) => createApp());
    }
    const app = await appPromise;
    return app(req, res);
  } catch (error) {
    console.error("Server error:", error);
    appPromise = undefined;
    if (!res.headersSent) {
      res.status(500).json({ error: "Server initialization failed" });
    }
  }
};
