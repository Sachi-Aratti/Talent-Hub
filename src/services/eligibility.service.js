'use strict';

function calculateEligibility(db, studentId, jobId) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
  if (!student || !job) return null;

  const reasons = [];
  if (student.cgpa < job.min_cgpa) reasons.push(`CGPA below ${job.min_cgpa}`);
  if (student.backlogs > job.max_backlogs) reasons.push(`Backlogs exceed ${job.max_backlogs}`);
  if (!job.branches.split(',').includes(student.branch)) reasons.push('Branch not eligible');

  return { student, job, eligible: reasons.length === 0, reasons };
}

module.exports = { calculateEligibility };
