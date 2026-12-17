"""Offline catalog and volume regression tests, no Stash or network."""
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
TITLE = "Example Movie 5"
URL = M["ADM"] + "/dvd_view_12345.html"


class CatalogTests(unittest.TestCase):
    def test_exact_print_requires_duration(self):
        f = {"duration": 120.5, "fingerprints": [{"type": "phash", "value": "abc0012345678901"}]}
        remote = {"duration": 121, "algorithm": "PHASH", "hash": "abc0012345678901"}
        def proof(**values):
            return M["same_print"](f, {"fingerprints": [dict(remote, **values)]})
        self.assertEqual(proof(), "phash")
        self.assertIsNone(proof(duration=131))
        self.assertIsNone(proof(hash="abc0012345678902"))
        self.assertIsNone(proof(algorithm="OSHASH"))

    def test_conflicting_titles_are_withheld(self):
        class Fake:
            def q(self, query, variables=None):
                if "findScenes" in query:
                    return {"findScenes": {"scenes": [{"id": "7", "files": [{"duration": 300,
                        "fingerprints": [{"type": "phash", "value": "abc0012345678901"}]}]}]}}
                if "stashBoxes" in query:
                    return {"configuration": {"general": {"stashBoxes": [{"endpoint": "https://stashdb.org/graphql"}]}}}
                hit = {"performers": [{"name": "Example"}], "fingerprints": [
                    {"algorithm": "PHASH", "hash": "abc0012345678901", "duration": 300}]}
                return {"scrapeMultiScenes": [[dict(hit, remote_site_id="x"), dict(hit, remote_site_id="y")]]}
        r = M["scene_proof"](Fake(), ["7"])
        self.assertEqual(r["conflicts"], ["7"])
        self.assertEqual(r["rows"]["7"], [])

    def test_cover_dimensions(self):
        import io
        jpeg = bytes.fromhex("ffd8 ffe0 0004 1234 ffc0 000b 08 011a 00c8 01 011100 ffd9")
        with patch.dict(M["cover_info"].__globals__, net_open=lambda *a, **k: io.BytesIO(jpeg)):
            self.assertEqual(M["cover_info"](M["ADM"] + "/images/medium/123.jpg"), [200, 282])
            self.assertIsNone(M["cover_info"]("https://example.org/123.jpg"))

    def test_disc_count_is_not_volume(self):
        for suffix in ["5", "05", "#05", "Vol. 5", "V", "5 (2 disc)"]:
            self.assertEqual(M["title_score"](TITLE, "Example Movie " + suffix), 1)
        for other in ["Example Movie", "Example Movie 4", "Example Movie 15"]:
            self.assertEqual(M["title_score"](TITLE, other), 0)

    def test_scene_numbers(self):
        for n in range(1, 7):
            self.assertEqual(M["scene_number_of"](f"Studio - {TITLE} Scene {n} 1080p.mp4"),
                             {"title": "Studio - " + TITLE, "n": n})

    def test_links(self):
        key = M["movie_key_of"]
        self.assertEqual(key(URL), key(M["ADM"] + "/xcart/adult_dvd/dvd_view.php?adult_dvd_id=12345"))
        self.assertEqual(key("https://www.adultfilmdatabase.com/video/123/a-movie/")["src"], "afdb")
        self.assertIsNone(key("https://invalid.example/adultfilmdatabase.com/video/1"))
        self.assertIsNone(key("https://www.adultfilmdatabase.com/actor/123"))

    def test_search(self):
        st = M["Stash"]({})
        st._cfg = {"key": None, "scrapers": [], "stashdb": "https://stashdb.org/graphql"}
        st.find_one = lambda kind, name: "11"
        def query(doc, variables=None):
            if "findStudios" in doc:
                return {"findStudios":{"studios":[{"id":"11","name":"Studio","aliases":[],"stash_ids":[]}]}}
            return {"scrapeSingleScene": [{"title": "Other Movie Scene 5"}]}
        st.q = query
        def page(url):
            if url == URL:
                return ('<meta property="og:url" content="' + URL + '">'
                        '<meta property="og:title" content="Example Movie 5 (2 disc)">'
                        '<dt>Studio</dt><dd><a>Studio</a></dd>')
            self.assertIn("search=Example+Movie+5", url)
            return ('<a href="/dvd_view_12345.html">No image</a>'
                    '<a href="/dvd_view_12345.html">Example Movie 5 (2 disc)</a>'
                    '<a href="/dvd_view_54321.html">Example Movie</a>')
        with patch.dict(M["lookup"].__globals__, adm_page=page):
            result = M["lookup"](st, {"title": "Studio - " + TITLE})
            self.assertIsNone(result["pick"])
            self.assertEqual([x["key"] for x in result["choices"]], ["adm:12345"])
            self.assertEqual(result["choices"][0]["studio"], "Studio")

    def test_scene_crosslink(self):
        class Box:
            def setup(self):
                return {"stashdb": "https://stashdb.org/graphql"}

            def q(self, doc, variables):
                return {"scrapeSingleScene": [{"title": TITLE + " Scene 2", "urls": [URL]},
                                              {"title": "Example Movie 2 Scene 5", "urls": [URL]}]}
        self.assertEqual([x["key"] for x in M["stashdb_hints"](Box(), TITLE, [])], ["adm:12345"])


if __name__ == "__main__":
    unittest.main()
