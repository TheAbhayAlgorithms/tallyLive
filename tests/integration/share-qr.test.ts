import jsQR from "jsqr";
import { NextRequest } from "next/server";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { GET as shortRedirect } from "@/app/[code]/route";
import { GET as getQr } from "@/app/api/v1/polls/[id]/qr/route";

describe("Feature 6 — Short code 308 redirect & QR code generation", () => {
  const createdPollIds: string[] = [];

  afterAll(async () => {
    if (createdPollIds.length > 0) {
      await db.poll.deleteMany({ where: { id: { in: createdPollIds } } });
    }
  });

  it("redirects /{code} to /p/{code} with 308 and returns 404 for invalid codes", async () => {
    const res = await shortRedirect(new NextRequest("http://localhost:3000/7Kp9mQx"), {
      params: Promise.resolve({ code: "7Kp9mQx" }),
    });
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("http://localhost:3000/p/7Kp9mQx");

    const bad = await shortRedirect(new NextRequest("http://localhost:3000/bad"), {
      params: Promise.resolve({ code: "bad" }),
    });
    expect(bad.status).toBe(404);
  });

  it("generates valid SVG and PNG QR codes that decode to APP_URL/p/{code}", async () => {
    const code = `QR${Date.now().toString().slice(-5)}`;
    const poll = await db.poll.create({
      data: {
        code,
        question: "QR decode test?",
        type: "SINGLE",
        status: "OPEN",
        options: {
          create: [
            { label: "Yes", position: 0 },
            { label: "No", position: 1 },
          ],
        },
      },
    });
    createdPollIds.push(poll.id);

    // SVG check
    const svgRes = await getQr(
      new NextRequest(`http://localhost:3000/api/v1/polls/${poll.code}/qr?format=svg`),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(svgRes.headers.get("Cache-Control")).toContain("max-age=86400");
    const svgText = await svgRes.text();
    expect(svgText).toContain("<svg");

    // PNG check + decode with jsQR
    const pngRes = await getQr(
      new NextRequest(
        `http://localhost:3000/api/v1/polls/${poll.code}/qr?format=png&size=256&fg=cccccc&bg=ffffff`,
      ),
      { params: Promise.resolve({ id: poll.code }) },
    );
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("Content-Type")).toBe("image/png");

    const buf = Buffer.from(await pngRes.arrayBuffer());
    const decodedPng = PNG.sync.read(buf);
    const qrDecoded = jsQR(
      new Uint8ClampedArray(decodedPng.data),
      decodedPng.width,
      decodedPng.height,
    );

    expect(qrDecoded?.data).toBe(`${env.APP_URL.replace(/\/+$/, "")}/p/${poll.code}`);
  });
});
