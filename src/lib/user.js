import { cookies } from "next/headers";
import { prisma } from "./prisma.js";

// ---------------------------------------------------------------------------
// STARTER AUTH — deliberately minimal.
// Each browser gets a random handle stored in a cookie, and a matching User row.
// That's enough to give every person their own isolated vehicles + history.
//
// When you're ready for real accounts, replace getCurrentUser() with your auth
// (NextAuth, Clerk, Supabase Auth, etc.) and return the authenticated user.
// Nothing else in the app needs to change — it just calls getCurrentUser().
// ---------------------------------------------------------------------------

export async function getCurrentUser() {
  const jar = await cookies();
  let handle = jar.get("forge_handle")?.value;

  if (!handle) {
    handle = "guest_" + Math.random().toString(36).slice(2, 10);
    jar.set("forge_handle", handle, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  }

  const user = await prisma.user.upsert({
    where: { handle },
    update: {},
    create: { handle },
  });
  return user;
}
