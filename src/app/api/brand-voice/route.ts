import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { brandVoiceInputSchema } from "@/lib/brand-voice";

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const profiles = await db.brandVoiceProfile.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ profiles });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = brandVoiceInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid brand voice profile",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const profile = await db.brandVoiceProfile.create({
    data: {
      userId,
      ...parsed.data,
    },
  });

  return NextResponse.json({ profile }, { status: 201 });
}
