import importlib.util
import json
import unittest
from xml.etree import ElementTree
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("navigation",ROOT/"scripts/generate-pipeline-navigation.py")
navigation=importlib.util.module_from_spec(spec)
spec.loader.exec_module(navigation)

RETAINED_VIEWS=("dashboard","handoffs","assignments","recovery","quality","review","analytics")

def read_projection():
    canonical=navigation.generate()
    def value(name):
        return json.loads(canonical.split("export const "+name+" = ",1)[1].splitlines()[0].removesuffix(";"))
    return canonical, value("pipelineViews"),value("pipelineLabels"),value("pipelineNavigation"),value("pipelineIcons")

class NavigationTests(unittest.TestCase):
    def test_projections_match_canonical_and_each_other(self):
        canonical, views, labels, menus, icons = read_projection()
        for worker in ("console","portal"):
            self.assertEqual((ROOT/worker/"worker/pipeline-navigation.js").read_text(),canonical)
        self.assertEqual(views,list(RETAINED_VIEWS))
        self.assertEqual(len(menus),15)
        self.assertEqual(set(menus),set(navigation.TERMS))
        retired={"knowledge","business-intelligence","social-media","seo","localization","productivity"}
        self.assertTrue(retired.isdisjoint(menus))
        self.assertEqual(labels["e-commerce"],"E-commerce")
        self.assertEqual([x["label"] for x in menus["e-commerce"]],["E-commerce dashboard","Handoffs","Assignments","Recovery","Store quality","Store review","Commerce analytics"])
        self.assertEqual(set(labels),set(menus))
        self.assertEqual(set(icons),set(menus))
        for domain, items in menus.items():
            self.assertEqual([x["id"] for x in items],list(RETAINED_VIEWS))
            self.assertTrue(all(set(x)=={"id","label"} for x in items))
            self.assertEqual(len({x["label"] for x in items}),7)
            self.assertTrue({"Live","Agents","Controls"}.isdisjoint(x["label"] for x in items))
            self.assertEqual(list(icons[domain]),list(RETAINED_VIEWS))

    def test_icons_are_complete_distinct_static_svg(self):
        expected=RETAINED_VIEWS
        _, _, _, _, icons = read_projection()
        self.assertEqual(set(icons),set(navigation.TERMS))
        flattened=[]
        for domain, views in icons.items():
            self.assertEqual(list(views),list(expected))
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
        self.assertEqual(len(set(flattened)),15*len(expected))
if __name__=="__main__":
    unittest.main()
