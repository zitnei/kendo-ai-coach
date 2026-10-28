import sqlite3
import unittest


def next_attempt(c, sha256, kind, created_by):
    return c.execute("SELECT COUNT(*) n FROM gt_labels WHERE sha256=? AND kind=? AND created_by=?",
                     (sha256, kind, created_by)).fetchone()["n"] + 1


class AttemptTest(unittest.TestCase):
    def test_attempt_is_scoped_and_increments(self):
        db = sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        db.execute("CREATE TABLE gt_labels(sha256 TEXT, kind TEXT, created_by TEXT)")
        self.assertEqual(next_attempt(db, "a", "positions", "u"), 1)
        db.execute("INSERT INTO gt_labels VALUES('a','positions','u')")
        self.assertEqual(next_attempt(db, "a", "positions", "u"), 2)
        self.assertEqual(next_attempt(db, "a", "strikes", "u"), 1)
        self.assertEqual(next_attempt(db, "a", "positions", "other"), 1)


if __name__ == "__main__":
    unittest.main()
