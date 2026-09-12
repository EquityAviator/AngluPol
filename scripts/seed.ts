// ============================================================================
// Seed script — demo teacher account + demo students with private links.
// Run: bun scripts/seed.ts
// Teacher credentials come from env (SEED_TEACHER_EMAIL / SEED_TEACHER_PASSWORD).
// ============================================================================

import { writeFileSync, mkdirSync, existsSync } from "fs";
import { resolve } from "path";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { createStudentToken } from "../src/lib/auth/student";

const db = new PrismaClient();

async function main() {
  // ---- teacher ----
  const email = (process.env.SEED_TEACHER_EMAIL ?? "teacher@anglopol.local").toLowerCase();
  const password = process.env.SEED_TEACHER_PASSWORD ?? "AngluPol2024!";
  const existing = await db.teacher.findUnique({ where: { email } });
  if (!existing) {
    await db.teacher.create({
      data: {
        email,
        name: "Demo Teacher",
        passwordHash: await hashPassword(password),
      },
    });
    console.log(`👩‍🏫 teacher created: ${email} / ${password}`);
  } else {
    console.log(`👩‍🏫 teacher exists: ${email}`);
  }

  // ---- demo students ----
  const links: { name: string; url: string }[] = [];
  const demoNames = ["Alice Kowalska", "Bartek Nowak"];
  for (const name of demoNames) {
    const existingStudent = await db.student.findFirst({ where: { name } });
    if (existingStudent) {
      links.push({ name, url: "(token already issued — regenerate in UI to get a fresh link)" });
      continue;
    }
    const { token, hash, hint } = await createStudentToken();
    await db.student.create({
      data: { name, tokenHash: hash, tokenHint: hint, level: name.startsWith("Alice") ? "A2" : "B1" },
    });
    const url = `${process.env.APP_URL ?? "http://localhost:3000"}/#/s/${token}`;
    links.push({ name, url });
    console.log(`🎓 student created: ${name} → ${url}`);
  }

  mkdirSync(resolve(process.cwd(), "data/processed"), { recursive: true });
  const outPath = resolve(process.cwd(), "data/processed/demo-links.json");
  writeFileSync(outPath, JSON.stringify({ teacher: { email, password }, links }, null, 2));
  console.log(`💾 demo links saved to ${outPath}`);
  void existsSync;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
