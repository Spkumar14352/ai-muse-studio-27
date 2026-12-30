import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/tts")({
  server: { handlers: { POST: async ({ request }) => {
    const { handleTtsRequest } = await import("@/lib/providers/tts-request.server");
    return handleTtsRequest(request);
  } } },
});
