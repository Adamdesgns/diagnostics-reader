import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/user";

// GET /api/history  ->  this user's diagnoses, newest first
export async function GET() {
  try {
    const user = await getCurrentUser();
    const rows = await prisma.diagnosis.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      take: 50,
      include: { vehicle: true },
    });

    const items = rows.map((d) => {
      let turn = null;
      try { turn = d.latestTurn ? JSON.parse(d.latestTurn) : null; } catch {}
      return {
        id: d.id,
        vehicle: d.vehicle?.label || "Vehicle",
        complaint: d.complaint,
        status: d.status,
        symptom: turn?.symptom || d.complaint,
        repair: turn?.repair || "",
        date: d.updatedAt,
      };
    });

    return NextResponse.json({ items });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
