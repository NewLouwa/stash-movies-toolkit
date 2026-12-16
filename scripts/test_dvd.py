"""Offline catalog and volume regression tests, no Stash or network."""
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
TITLE = "Example Movie 5"
URL = M["ADM"] + "/dvd_view_12345.html"


class CatalogTests(unittest.TestCase):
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
        st.q = lambda doc, variables: {"scrapeSingleScene": [{"title": "Other Movie Scene 5"}]}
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
