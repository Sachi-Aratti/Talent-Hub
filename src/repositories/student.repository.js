'use strict';

function searchByBranch(db, branch) {
  // Parameterised query: user input is bound as data, never concatenated into SQL.
  // Only the columns needed for shortlisting are returned (data minimisation).
  return db
    .prepare('SELECT id, roll_no, name, branch, cgpa, backlogs FROM students WHERE branch = ?')
    .all(branch);
}

module.exports = { searchByBranch };
