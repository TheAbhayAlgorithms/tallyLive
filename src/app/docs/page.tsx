import Script from "next/script";

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-white">
      <div
        id="api-reference"
        data-url="/api/v1/openapi.json"
        className="min-h-screen"
      />
      <Script
        src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"
        strategy="afterInteractive"
      />
    </main>
  );
}
