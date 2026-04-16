import HookAssetIngestor from "@/app/components/HookAssetIngestor";

export default function Home() {
  return (
    <main style={{ padding: 24, maxWidth: 640 }}>
      <h1 style={{ fontSize: "1.25rem", marginBottom: 16 }}>Hook Asset Ingestor</h1>
      <HookAssetIngestor />
    </main>
  );
}
