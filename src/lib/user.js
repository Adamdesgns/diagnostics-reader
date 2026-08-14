import { cookies } from "next/headers";
import { randomBytes, randomUUID } from "crypto";
import { prisma } from "./prisma.js";

// ---------------------------------------------------------------------------
// STARTER AUTH — guest sessions, but non-forgeable.
//
// Each browser gets its own isolated vehicles + history via a session cookie.
// The cookie holds an OPAQUE, server-issued random token — never a user id or
// handle the client could set. On each request we look that token up in the
// Session table and return the user it maps to. A client cannot become another
// user by editing the cookie: it would have to guess a 256-bit CSPRNG token.
//
// This is still "guest" identity (no email/login) — but it is no longer
// impersonatable. When you're ready for real accounts, replace getCurrentUser()
// with your auth (NextAuth, Clerk, Supabase Auth, etc.) and return the
// authenticated user. Nothing else in the app needs to change.
// ---------------------------------------------------------------------------

const COOKIE = "forge_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365; // 1 year

// Must be called from a Route Handler or Server Action (it may set a cookie).
export async function getCurrentUser() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;

  // Valid, unexpired session -> return its user. This is the ONLY way the
  // client's cookie is trusted, and only after the token matches a server row.
  if (token) {
    const session = await prisma.session.findUnique({
      where: { token },
      include: { user: true },
    });
    if (session && session.expiresAt > new Date()) {
      return session.user;
    }
  }

  // No valid session -> mint a fresh guest user and a server-issued token.
  const newToken = randomBytes(32).toString("base64url"); // 256-bit, CSPRNG
  const user = await prisma.user.create({
    data: {
      handle: "guest_" + randomUUID(),
      sessions: {
        create: {
          token: newToken,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        },
      },
    },
  });

  jar.set(COOKIE, newToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    path: "/",
  });

  return user;
}
