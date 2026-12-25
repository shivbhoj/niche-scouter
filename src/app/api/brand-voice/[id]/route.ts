import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { brandVoiceInputSchema } from "@/lib/brand-voice";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await db.brandVoiceProfile.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Brand voice profile not found" }, { status: 404 });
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

  const profile = await db.brandVoiceProfile.update({
    where: { id },
    data: parsed.data,
  });

  return NextResponse.json({ profile });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await db.brandVoiceProfile.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Brand voice profile not found" }, { status: 404 });
  }

  await db.brandVoiceProfile.delete({ where: { id } });
  return NextResponse.json({ deleted: true, id });
}
