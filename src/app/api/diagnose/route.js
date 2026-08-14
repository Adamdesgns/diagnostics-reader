import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/user";
import { runForge, parseTurn } from "@/lib/anthropic";
import { CAPS, clip, getClientIp, checkDiagnoseLimits } from "@/lib/limits";

// POST /api/diagnose
// Body (start):    { intake: { vehicle, mileage, exp, tools, safe, complaint } }
// Body (continue): { diagnosisId, message }
//
// Returns: { diagnosisId, turn }
export async function POST(req) {
  try {
    // Rate/spend limits FIRST — keyed on client IP, not user id, and enforced
    // before we create any user row or dispatch the paid Claude call. A client
    // can mint unlimited guest users, so a per-user limit would be bypassable;
    // the IP + global-daily ceiling is what actually bounds the bill.
    const ip = getClientIp(req);
    const limit = await checkDiagnoseLimits(ip);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Rate limit reached — try again later." },
        { status: 429 }
      );
    }

    const user = await getCurrentUser();

    const body = await req.json();

    let diagnosis;
    let messages;

    if (body.diagnosisId) {
      // ---- continue an existing job ----
      diagnosis = await prisma.diagnosis.findFirst({
        where: { id: String(body.diagnosisId), userId: user.id },
      });
      if (!diagnosis) {
        return NextResponse.json({ error: "Diagnosis not found" }, { status: 404 });
      }
      messages = JSON.parse(diagnosis.messages);
      if (messages.length >= CAPS.maxTurns) {
        return NextResponse.json(
          { error: "This diagnosis is very long — start a new one (copy the handoff summary to carry it over)." },
          { status: 400 }
        );
      }
      messages.push({ role: "user", content: clip(body.message, CAPS.message) });
    } else {
      // ---- start a new job ----
      const i = body.intake || {};
      if (!i.vehicle || !i.complaint) {
        return NextResponse.json({ error: "vehicle and complaint required" }, { status: 400 });
      }
      const vLabel = clip(i.vehicle, CAPS.vehicle);
      const vMiles = clip(i.mileage, CAPS.mileage);
      const complaint = clip(i.complaint, CAPS.complaint);
      const tools = Array.isArray(i.tools)
        ? i.tools.slice(0, 10).map((t) => clip(t, 30)).join(", ")
        : "";

      const vehicle = await prisma.vehicle.create({
        data: { userId: user.id, label: vLabel, mileage: vMiles || null },
      });

      const intakeMsg = `INTAKE
Vehicle: ${vLabel}${vMiles ? ` (~${vMiles} mi)` : ""}
Experience: ${clip(i.exp, 30) || "Experienced DIYer"}
Safety status: ${i.safe === "unsafe" ? "USER FLAGGED UNSAFE — treat with caution" : "safe to work on"}
Tools on hand: ${tools || "none"}
Complaint: ${complaint}

Give the quick read and the first test.`;

      messages = [{ role: "user", content: intakeMsg }];
      diagnosis = await prisma.diagnosis.create({
        data: {
          userId: user.id,
          vehicleId: vehicle.id,
          complaint,
          messages: JSON.stringify(messages),
        },
      });
    }

    // ---- call the diagnostic brain ----
    const raw = await runForge(messages);
    messages.push({ role: "assistant", content: raw });

    let turn;
    try {
      turn = parseTurn(raw);
    } catch {
      // Don't echo raw model output to the client — log it server-side instead.
      console.error("Unparseable diagnostic turn:", raw?.slice(0, 500));
      return NextResponse.json({ error: "The diagnostic engine returned a bad turn — try again." }, { status: 502 });
    }

    await prisma.diagnosis.update({
      where: { id: diagnosis.id },
      data: {
        messages: JSON.stringify(messages),
        latestTurn: JSON.stringify(turn),
        status: turn.phase === "complete" ? "complete" : "open",
      },
    });

    return NextResponse.json({ diagnosisId: diagnosis.id, turn });
  } catch (err) {
    console.error(err);
    if (err?.status === 401) {
      return NextResponse.json(
        { error: "Diagnostic engine unreachable — the server's API key is missing or invalid." },
        { status: 503 }
      );
    }
    if (err?.status === 429 || err?.status === 529) {
      return NextResponse.json(
        { error: "The diagnostic engine is busy — try again in a moment." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
