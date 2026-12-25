import { describe, it, expect, afterEach, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";

const SESSION_COOKIE_NAME = "authjs.session-token";

describe("Auth.js secret configuration", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalNextAuthSecret = process.env.NEXTAUTH_SECRET;
  const originalTrustHost = process.env.AUTH_TRUST_HOST;

  afterEach(() => {
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;

    if (originalNextAuthSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = originalNextAuthSecret;

    if (originalTrustHost === undefined) delete process.env.AUTH_TRUST_HOST;
    else process.env.AUTH_TRUST_HOST = originalTrustHost;

    vi.resetModules();
  });

  it("does not define a hardcoded secret fallback in src/lib/auth.ts", () => {
    const authSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/auth.ts"),
      "utf8"
    );
    expect(authSource).not.toMatch(/secret\s*:\s*[^,\n]*["'`]/);
  });

  it("fails closed when AUTH_SECRET is unset even with a forged session cookie", async () => {
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
    process.env.AUTH_TRUST_HOST = "true";
    vi.resetModules();

    const attackerSecret = crypto.randomBytes(32).toString("base64");
    const forgedToken = await encode({
      token: {
        uid: "victim-user-id",
        email: "victim@example.test",
        sub: "victim-user-id",
      },
      secret: attackerSecret,
      salt: SESSION_COOKIE_NAME,
    });

    const { handlers } = await import("@/lib/auth");
    const req = new NextRequest("http://127.0.0.1:3000/api/auth/session", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${forgedToken}`,
      },
    });

    const res = await handlers.GET(req);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { user?: unknown; message?: string };
    expect(body.user).toBeUndefined();
  });

  it("fails closed when AUTH_SECRET is an empty string", async () => {
    process.env.AUTH_SECRET = "";
    delete process.env.NEXTAUTH_SECRET;
    process.env.AUTH_TRUST_HOST = "true";
    vi.resetModules();

    const { handlers } = await import("@/lib/auth");
    const req = new NextRequest("http://127.0.0.1:3000/api/auth/session");

    const res = await handlers.GET(req);
    expect(res.status).toBe(500);
  });

  it("rejects cookies encrypted with a wrong secret and accepts cookies encrypted with AUTH_SECRET", async () => {
    const deploymentSecret = crypto.randomBytes(32).toString("base64");
    const wrongSecret = crypto.randomBytes(32).toString("base64");

    process.env.AUTH_SECRET = deploymentSecret;
    delete process.env.NEXTAUTH_SECRET;
    process.env.AUTH_TRUST_HOST = "true";
    vi.resetModules();

    const { handlers } = await import("@/lib/auth");

    const forgedToken = await encode({
      token: {
        uid: "victim-user-id",
        email: "victim@example.test",
        sub: "victim-user-id",
      },
      secret: wrongSecret,
      salt: SESSION_COOKIE_NAME,
    });

    const forgedReq = new NextRequest("http://127.0.0.1:3000/api/auth/session", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${forgedToken}`,
      },
    });
    const forgedRes = await handlers.GET(forgedReq);
    expect(forgedRes.status).toBe(200);
    expect(await forgedRes.json()).toBeNull();

    const validToken = await encode({
      token: {
        uid: "valid-user-id",
        email: "valid@example.test",
        sub: "valid-user-id",
      },
      secret: deploymentSecret,
      salt: SESSION_COOKIE_NAME,
    });

    const validReq = new NextRequest("http://127.0.0.1:3000/api/auth/session", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${validToken}`,
      },
    });
    const validRes = await handlers.GET(validReq);
    expect(validRes.status).toBe(200);
    const session = (await validRes.json()) as {
      user?: { id?: string; email?: string };
    };
    expect(session?.user?.id).toBe("valid-user-id");
    expect(session?.user?.email).toBe("valid@example.test");
  });
});
