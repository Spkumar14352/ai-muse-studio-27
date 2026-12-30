import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/generate-image")({
  server: { handlers: { POST: async ({ request }) => {
    const { handleImageRequest } = await import("@/lib/providers/image-request.server");
    return handleImageRequest(request);
  } } },
});
