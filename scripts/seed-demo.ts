// ============================================================================
// Demo data — gives the two seeded students a realistic starting state:
// custom sets, assigned vocabulary, activities and assignments.
// Run: bun scripts/seed-demo.ts
// ============================================================================

import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function pickSenseIds(cefr: string[], count: number): Promise<string[]> {
  const senses = await db.sense.findMany({
    where: { active: true, qcStatus: "PASSED", cefr: { in: cefr } },
    orderBy: { freqRank: { sort: "asc", nulls: "last" } },
    take: count,
    select: { id: true },
  });
  return senses.map((s) => s.id);
}

async function main() {
  const teacher = await db.teacher.findFirst({ where: { email: "teacher@anglopol.local" } });
  if (!teacher) throw new Error("Run scripts/seed.ts first");
  const alice = await db.student.findFirst({ where: { name: "Alice Kowalska" } });
  const bartek = await db.student.findFirst({ where: { name: "Bartek Nowak" } });
  if (!alice || !bartek) throw new Error("Run scripts/seed.ts first");

  // ---- sets ----
  const a1a2 = await pickSenseIds(["A1", "A2"], 40);
  const b1 = await pickSenseIds(["B1"], 25);
  const food = await db.category.findFirst({ where: { slug: { contains: "food" }, level: 1 } });
  let foodSenseIds: string[] = [];
  if (food) {
    const rows = await db.senseCategory.findMany({
      where: { categoryId: { in: await db.category.findMany({ where: { OR: [{ parentId: food.id }, { id: food.id }] }, select: { id: true } }).then((cs) => cs.map((c) => c.id)) } },
      take: 30,
      include: { sense: { select: { active: true } } },
    });
    foodSenseIds = rows.filter((r) => r.sense.active).map((r) => r.senseId);
  }
  if (foodSenseIds.length < 10) foodSenseIds = (await pickSenseIds(["A1", "A2", "B1"], 30));

  const setDefs = [
    { name: "A1–A2 Starter Pack", description: "First 40 high-frequency senses", ids: a1a2 },
    { name: "B1 Progress", description: "Intermediate vocabulary", ids: b1 },
    { name: "Food & Drink", description: "Everyday food vocabulary", ids: foodSenseIds },
  ];
  const createdSets = new Map<string, string>();
  for (const def of setDefs) {
    const existing = await db.vocabularySet.findFirst({ where: { name: def.name, teacherId: teacher.id } });
    if (existing) {
      createdSets.set(def.name, existing.id);
      continue;
    }
    const set = await db.vocabularySet.create({
      data: {
        teacherId: teacher.id,
        name: def.name,
        description: def.description,
        items: { create: def.ids.map((senseId) => ({ senseId })) },
      },
    });
    createdSets.set(def.name, set.id);
    console.log(`set created: ${def.name} (${def.ids.length})`);
  }

  // ---- assign vocabulary states to students ----
  async function assignVocab(studentId: string, senseIds: string[]) {
    const existing = await db.studentSenseState.findMany({
      where: { studentId, senseId: { in: senseIds } },
      select: { senseId: true },
    });
    const have = new Set(existing.map((e) => e.senseId));
    const rows = senseIds.filter((id) => !have.has(id)).map((senseId) => ({
      studentId, senseId, status: "ASSIGNED", assignedAt: new Date(), lastModifiedBy: "TEACHER",
    }));
    if (rows.length) await db.studentSenseState.createMany({ data: rows });
    return rows.length;
  }
  const nA = await assignVocab(alice.id, a1a2);
  const nB = await assignVocab(bartek.id, b1);
  console.log(`assigned: Alice +${nA}, Bartek +${nB}`);

  // ---- activities ----
  async function ensureActivity(type: string, title: string, config: object, setId: string) {
    const existing = await db.activity.findFirst({ where: { title, teacherId: teacher.id } });
    if (existing) return existing;
    const set = await db.vocabularySet.findUnique({ where: { id: setId }, include: { items: { select: { senseId: true } } } });
    if (!set) throw new Error(`set not found ${setId}`);
    return db.activity.create({
      data: {
        teacherId: teacher.id,
        type,
        title,
        config: JSON.stringify(config),
        senseIds: JSON.stringify(set.items.map((i) => i.senseId)),
      },
    });
  }
  const starterSet = createdSets.get("A1–A2 Starter Pack")!;
  const b1Set = createdSets.get("B1 Progress")!;
  const foodSet = createdSets.get("Food & Drink")!;
  const act1 = await ensureActivity("FLASHCARDS", "Starter Flashcards — EN→PL", { direction: "EN_PL", itemCount: 12 }, starterSet);
  const act2 = await ensureActivity("MEMORY", "Food Memory Game", { pairCount: 6 }, foodSet);
  const act3 = await ensureActivity("QUIZ", "B1 Quiz Challenge", { direction: "MIXED", itemCount: 10, optionsCount: 4 }, b1Set);
  const act4 = await ensureActivity("FILL_BLANK", "Starter Fill-in-the-Blank", { itemCount: 8, showHint: true }, starterSet);
  console.log("activities ensured: 4");

  // ---- assignments ----
  const now = Date.now();
  const assigns = [
    { studentId: alice.id, activityId: act1.id, dueAt: new Date(now + 3 * 864e5) },
    { studentId: alice.id, activityId: act2.id, dueAt: new Date(now + 7 * 864e5) },
    { studentId: bartek.id, activityId: act3.id, dueAt: new Date(now + 5 * 864e5) },
    { studentId: bartek.id, activityId: act4.id, dueAt: null },
  ];
  for (const a of assigns) {
    const existing = await db.assignment.findFirst({ where: { studentId: a.studentId, activityId: a.activityId } });
    if (!existing) await db.assignment.create({ data: a });
  }
  console.log("assignments ensured: 4");
  console.log("✅ demo data ready");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
