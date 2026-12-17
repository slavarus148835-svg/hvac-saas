import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TANEEV.CLIMATE",
    short_name: "TANEEV.CLIMATE",
    description: "Рабочее пространство мастера: калькулятор монтажа, история и прайс.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7fa",
    theme_color: "#f6f7fa",
    lang: "ru",
    icons: [
      { src: "/workspace-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/workspace-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
