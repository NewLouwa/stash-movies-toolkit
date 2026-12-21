"""Offline TPDB retrieval regression. Run with python scripts/test_movie_retrieval.py."""
import runpy
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
TARGET = dict(title="Pirates", slug="digitalplayground-pirates", site={"name": "Digital Playground"},
              date="2005-09-26", duration=7400, scenes=[])
OTHER = dict(title="Pirates", slug="knight-breeders-pirates", site={"name": "Knight Breeders"},
             date="2020-04-04", duration=3300)
ROWS = [OTHER] + [dict(OTHER, slug="other-%d" % i) for i in range(25)] + [TARGET]


class Provider:
    def __init__(self):
        self.calls = []

    def tpdb(self, path):
        assert M["PATH_OK"].match(path)
        params = parse_qs(urlsplit(path).query)
        assert params["per_page"] == ["15"]
        query, page = params["q"][0], int(params["page"][0])
        self.calls.append((query, page))
        rows = {"Pirates": ROWS, "Pirates 2005": ROWS[:6] + [TARGET],
                "Digital Playground Pirates": [TARGET]}.get(query, [])
        return rows[(page - 1) * 15:page * 15]


class Retrieval(unittest.TestCase):
    def test_pirates(self):
        st = Provider()
        ctx = M["context_of"]({"scenes": [{"files": [{"duration": 7740}]}]})
        ctx.update(folderYear=2005, folderStudio="Digital Playground", studios=["Digital Playground"])
        rows = M["search_site"](st, "tpdb", "Pirates", ctx, [])
        self.assertEqual(rows[0]["key"], "tpdb:digitalplayground-pirates")
        self.assertEqual(rows[0]["base"], 1)
        self.assertEqual(sum(r["key"] == rows[0]["key"] for r in rows), 1)
        for q in ["Digital Playground Pirates 2005", "Digital Playground Pirates", "Pirates 2005"]:
            self.assertIn((q, 1), st.calls)
        self.assertIn(("Pirates", 2), st.calls)

    def test_ambiguous(self):
        st = Provider()
        rows = M["search_site"](st, "tpdb", "Pirates", M["context_of"]({}), [])
        self.assertEqual(st.calls, [("Pirates", 1), ("Pirates", 2)])
        self.assertIsNone(M["decide_match"](rows)["use"])

    def test_repeated_page(self):
        st = Provider()
        st.tpdb = lambda path: st.calls.append(path) or ROWS[:15]
        self.assertEqual(len(M["tpdb_movie_rows"](st, "Pirates")), 15)
        self.assertEqual(len(st.calls), 2)

    def test_limit(self):
        st = Provider()
        st.tpdb = lambda path: st.calls.append(path) or [
            dict(OTHER, slug="film-%d-%d" % (len(st.calls), n)) for n in range(15)]
        self.assertEqual(len(M["tpdb_movie_rows"](st, "Pirates")), 100)
        self.assertEqual(len(st.calls), 7)


if __name__ == "__main__":
    unittest.main()
