-- CreateEnum
CREATE TYPE "YtdOpeningSource" AS ENUM ('PREVIOUS_SYSTEM', 'PREVIOUS_EMPLOYER');

-- CreateTable
CREATE TABLE "payroll_ytd_openings" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "through_month" INTEGER NOT NULL,
    "source" "YtdOpeningSource" NOT NULL,
    "normal_remuneration" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "additional_remuneration" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "epf_employee" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "pcb" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "zakat" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_ytd_openings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_ytd_openings_employee_id_year_source_key" ON "payroll_ytd_openings"("employee_id", "year", "source");

-- AddForeignKey
ALTER TABLE "payroll_ytd_openings" ADD CONSTRAINT "payroll_ytd_openings_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

