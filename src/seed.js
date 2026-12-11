'use strict';
// DUMMY DATA ONLY - for local lab use. Never use these credentials anywhere real.
const { hashPassword } = require('./auth');

function seed(db) {
  const pw = hashPassword('Passw0rd!');
  const addStudent = db.prepare(
    'INSERT INTO students (roll_no, name, email, phone, dob, address, branch, cgpa, backlogs) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  addStudent.run('01FE22BCS001', 'Aarav Kulkarni', 'aarav@example.test', '9000000001', '2004-03-14', '12 Demo Street, Hubballi', 'CSE', 8.7, 0);
  addStudent.run('01FE22BEC002', 'Diya Patil', 'diya@example.test', '9000000002', '2004-07-02', '34 Sample Road, Dharwad', 'ECE', 7.1, 1);
  addStudent.run('01FE22BCS003', 'Rohan Naik', 'rohan@example.test', '9000000003', '2003-11-25', '56 Test Lane, Belagavi', 'CSE', 6.2, 2);

  const addUser = db.prepare('INSERT INTO users (username, password_hash, role, student_id) VALUES (?,?,?,?)');
  addUser.run('tpo1', pw, 'tpo', null);
  addUser.run('rec1', pw, 'recruiter', null);
  addUser.run('stud1', pw, 'student', 1);
  addUser.run('stud2', pw, 'student', 2);
  addUser.run('stud3', pw, 'student', 3);

  const addJob = db.prepare(
    'INSERT INTO jobs (title, company, min_cgpa, max_backlogs, branches, created_by) VALUES (?,?,?,?,?,?)'
  );
  addJob.run('Backend Engineer', 'Acme Corp', 7.5, 0, 'CSE,ISE', 2);
  addJob.run('Embedded Engineer', 'Zenith Systems', 6.5, 1, 'ECE,EEE', 2);
}
module.exports = { seed };
