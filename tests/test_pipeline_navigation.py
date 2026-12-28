import importlib.util
import json
import unittest
from xml.etree import ElementTree
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("navigation",ROOT/"scripts/generate-pipeline-navigation.py")
navigation=importlib.util.module_from_spec(spec)
spec.loader.exec_module(navigation)

class NavigationTests(unittest.TestCase):
    def test_projections_match_canonical_and_each_other(self):
        canonical=navigation.generate()
        for worker in ("console","portal"):
            self.assertEqual((ROOT/worker/"worker/pipeline-navigation.js").read_text(),canonical)
        menus=json.loads(canonical.split("export const pipelineNavigation = ",1)[1].splitlines()[0].removesuffix(";"))
        self.assertEqual(len(menus),20)
        self.assertEqual(set(menus),set(navigation.TERMS))
        for items in menus.values():
            self.assertEqual([x["id"] for x in items],list(navigation.VIEWS))
            self.assertTrue(all(set(x)=={"id","label"} for x in items))
            self.assertEqual(len({x["label"] for x in items}),9)
            self.assertNotIn("Controls",[x["label"] for x in items])
    def test_icons_are_complete_distinct_static_svg(self):
        canonical=navigation.generate()
        icons=json.loads(canonical.split("export const pipelineIcons = ",1)[1].splitlines()[0].removesuffix(";"))
        self.assertEqual(set(icons),set(navigation.TERMS))
        flattened=[]
        for domain, views in icons.items():
            self.assertEqual(list(views),list(navigation.VIEWS))
            for view, markup in views.items():
                flattened.append(markup)
                svg=ElementTree.fromstring(markup)
                self.assertEqual(svg.tag,"svg")
                self.assertEqual(svg.attrib["viewBox"],"0 0 24 24")
                self.assertEqual(svg.attrib["stroke"],"currentColor")
                self.assertEqual(svg.attrib["aria-hidden"],"true")
                self.assertEqual(svg.attrib["focusable"],"false")
                paths=svg.findall(".//path")
                self.assertEqual(len(paths),1 if view=="dashboard" else 2)
                for node in svg.iter():
                    self.assertIn(node.tag,{"svg","g","path"})
                    self.assertFalse(any(k.lower().startswith("on") or "href" in k for k in node.attrib))
                self.assertTrue(all(path.attrib.get("d") for path in paths))
        self.assertEqual(len(set(flattened)),180)
if __name__=="__main__":
    unittest.main()
