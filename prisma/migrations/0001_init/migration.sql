-- CreateTable
CREATE TABLE "Teacher" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'TEACHER',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "TeacherSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "teacherId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "userAgent" TEXT,
    "ip" TEXT,
    CONSTRAINT "TeacherSession_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Word" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lemma" TEXT NOT NULL,
    "display" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Sense" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "wordId" TEXT NOT NULL,
    "senseKey" TEXT NOT NULL,
    "senseIndex" INTEGER NOT NULL,
    "pos" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "definitionPl" TEXT,
    "cefr" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "cefrSource" TEXT,
    "cefrConfidence" TEXT NOT NULL DEFAULT 'LOW',
    "freqRank" INTEGER,
    "freqBand" TEXT,
    "isArchaic" BOOLEAN NOT NULL DEFAULT false,
    "isTechnical" BOOLEAN NOT NULL DEFAULT false,
    "isProperNoun" BOOLEAN NOT NULL DEFAULT false,
    "qcStatus" TEXT NOT NULL DEFAULT 'PASSED',
    "qcNotes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Sense_wordId_fkey" FOREIGN KEY ("wordId") REFERENCES "Word" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SenseTranslation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "senseId" TEXT NOT NULL,
    "polish" TEXT NOT NULL,
    "primary" BOOLEAN NOT NULL DEFAULT false,
    "register" TEXT,
    "source" TEXT,
    CONSTRAINT "SenseTranslation_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExampleSentence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "senseId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "blanked" TEXT,
    "origin" TEXT NOT NULL,
    "source" TEXT,
    CONSTRAINT "ExampleSentence_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "namePl" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "parentId" TEXT,
    CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SenseCategory" (
    "senseId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY ("senseId", "categoryId"),
    CONSTRAINT "SenseCategory_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SenseCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SemanticRelation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fromSenseId" TEXT NOT NULL,
    "toSenseId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    CONSTRAINT "SemanticRelation_fromSenseId_fkey" FOREIGN KEY ("fromSenseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SemanticRelation_toSenseId_fkey" FOREIGN KEY ("toSenseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "level" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "tokenCreatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tokenRevokedAt" DATETIME,
    "deactivatedAt" DATETIME,
    "lastAccessAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "StudentSessionToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'session',
    "expiresAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudentSessionToken_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ActivityToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "assignmentId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "linkType" TEXT NOT NULL,
    "expiresAt" DATETIME,
    "usedAt" DATETIME,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActivityToken_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ActivityToken_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VocabularySet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "teacherId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VocabularySet_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VocabularySetItem" (
    "setId" TEXT NOT NULL,
    "senseId" TEXT NOT NULL,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("setId", "senseId"),
    CONSTRAINT "VocabularySetItem_setId_fkey" FOREIGN KEY ("setId") REFERENCES "VocabularySet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VocabularySetItem_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "teacherId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "senseIds" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Activity_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "dueAt" DATETIME,
    "instructions" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "score" REAL,
    CONSTRAINT "Assignment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Assignment_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ActivitySession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "activityId" TEXT,
    "assignmentId" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "senseIds" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "answerKey" TEXT,
    "items" TEXT,
    "currentIndex" INTEGER NOT NULL DEFAULT 0,
    "progress" TEXT,
    "mirrorVersion" INTEGER NOT NULL DEFAULT 0,
    "score" REAL,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ActivitySession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ActivitySession_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ActivitySession_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudentSenseState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "senseId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "fsrsState" TEXT NOT NULL DEFAULT 'NEW',
    "difficulty" REAL,
    "stability" REAL,
    "retrievability" REAL,
    "lastReviewAt" DATETIME,
    "nextReviewAt" DATETIME,
    "learningStep" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "firstLearnedAt" DATETIME,
    "assignedAt" DATETIME,
    "manualOverride" BOOLEAN NOT NULL DEFAULT false,
    "lastModifiedBy" TEXT NOT NULL DEFAULT 'AUTO',
    "overrideNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudentSenseState_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudentSenseState_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stateId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "senseId" TEXT NOT NULL,
    "activityType" TEXT NOT NULL,
    "sessionId" TEXT,
    "rating" INTEGER NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "stateBefore" TEXT NOT NULL,
    "stateAfter" TEXT NOT NULL,
    "elapsedMs" INTEGER,
    "reviewedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewLog_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "StudentSenseState" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LearningEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT,
    "studentId" TEXT NOT NULL,
    "senseId" TEXT,
    "activityType" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "direction" TEXT,
    "response" TEXT,
    "correct" BOOLEAN,
    "responseTimeMs" INTEGER,
    "sequence" INTEGER NOT NULL,
    "eventVersion" INTEGER NOT NULL DEFAULT 1,
    "payload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ActivitySession" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LearningEvent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningEvent_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "Sense" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Teacher_email_key" ON "Teacher"("email");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherSession_tokenHash_key" ON "TeacherSession"("tokenHash");

-- CreateIndex
CREATE INDEX "TeacherSession_teacherId_idx" ON "TeacherSession"("teacherId");

-- CreateIndex
CREATE UNIQUE INDEX "Word_lemma_key" ON "Word"("lemma");

-- CreateIndex
CREATE INDEX "Word_lemma_idx" ON "Word"("lemma");

-- CreateIndex
CREATE UNIQUE INDEX "Sense_senseKey_key" ON "Sense"("senseKey");

-- CreateIndex
CREATE INDEX "Sense_wordId_idx" ON "Sense"("wordId");

-- CreateIndex
CREATE INDEX "Sense_cefr_idx" ON "Sense"("cefr");

-- CreateIndex
CREATE INDEX "Sense_pos_idx" ON "Sense"("pos");

-- CreateIndex
CREATE INDEX "Sense_qcStatus_idx" ON "Sense"("qcStatus");

-- CreateIndex
CREATE INDEX "SenseTranslation_senseId_idx" ON "SenseTranslation"("senseId");

-- CreateIndex
CREATE INDEX "SenseTranslation_polish_idx" ON "SenseTranslation"("polish");

-- CreateIndex
CREATE INDEX "ExampleSentence_senseId_idx" ON "ExampleSentence"("senseId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE INDEX "Category_parentId_idx" ON "Category"("parentId");

-- CreateIndex
CREATE INDEX "SenseCategory_categoryId_idx" ON "SenseCategory"("categoryId");

-- CreateIndex
CREATE INDEX "SemanticRelation_fromSenseId_idx" ON "SemanticRelation"("fromSenseId");

-- CreateIndex
CREATE INDEX "SemanticRelation_toSenseId_idx" ON "SemanticRelation"("toSenseId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_tokenHash_key" ON "Student"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "StudentSessionToken_tokenHash_key" ON "StudentSessionToken"("tokenHash");

-- CreateIndex
CREATE INDEX "StudentSessionToken_studentId_idx" ON "StudentSessionToken"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityToken_assignmentId_key" ON "ActivityToken"("assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityToken_tokenHash_key" ON "ActivityToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ActivityToken_studentId_idx" ON "ActivityToken"("studentId");

-- CreateIndex
CREATE INDEX "VocabularySet_teacherId_idx" ON "VocabularySet"("teacherId");

-- CreateIndex
CREATE INDEX "VocabularySetItem_senseId_idx" ON "VocabularySetItem"("senseId");

-- CreateIndex
CREATE INDEX "Activity_teacherId_idx" ON "Activity"("teacherId");

-- CreateIndex
CREATE INDEX "Activity_type_idx" ON "Activity"("type");

-- CreateIndex
CREATE INDEX "Assignment_studentId_idx" ON "Assignment"("studentId");

-- CreateIndex
CREATE INDEX "Assignment_status_idx" ON "Assignment"("status");

-- CreateIndex
CREATE INDEX "ActivitySession_studentId_idx" ON "ActivitySession"("studentId");

-- CreateIndex
CREATE INDEX "ActivitySession_status_idx" ON "ActivitySession"("status");

-- CreateIndex
CREATE INDEX "StudentSenseState_studentId_status_idx" ON "StudentSenseState"("studentId", "status");

-- CreateIndex
CREATE INDEX "StudentSenseState_nextReviewAt_idx" ON "StudentSenseState"("nextReviewAt");

-- CreateIndex
CREATE INDEX "StudentSenseState_senseId_idx" ON "StudentSenseState"("senseId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentSenseState_studentId_senseId_key" ON "StudentSenseState"("studentId", "senseId");

-- CreateIndex
CREATE INDEX "ReviewLog_studentId_senseId_idx" ON "ReviewLog"("studentId", "senseId");

-- CreateIndex
CREATE INDEX "ReviewLog_sessionId_idx" ON "ReviewLog"("sessionId");

-- CreateIndex
CREATE INDEX "LearningEvent_sessionId_sequence_idx" ON "LearningEvent"("sessionId", "sequence");

-- CreateIndex
CREATE INDEX "LearningEvent_studentId_createdAt_idx" ON "LearningEvent"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "LearningEvent_type_idx" ON "LearningEvent"("type");

