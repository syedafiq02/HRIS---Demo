-- Business constraints for year-to-date opening balances
ALTER TABLE "payroll_ytd_openings" ADD CONSTRAINT "ytd_opening_month_chk" CHECK ("through_month" BETWEEN 1 AND 12);
ALTER TABLE "payroll_ytd_openings" ADD CONSTRAINT "ytd_opening_amounts_chk" CHECK ("normal_remuneration" >= 0 AND "additional_remuneration" >= 0 AND "epf_employee" >= 0 AND "pcb" >= 0 AND "zakat" >= 0);
