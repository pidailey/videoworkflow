import importlib.util
import json
import unittest
from xml.etree import ElementTree
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("navigation",ROOT/"scripts/generate-pipeline-navigation.py")
navigation=importlib.util.module_from_spec(spec)
spec.loader.exec_module(navigation)

CONSOLE_VIEWS=("dashboard","live","handoffs","assignments","recovery","quality","agents","review","analytics")
PORTAL_VIEWS=("dashboard","handoffs","assignments","recovery","quality","review","analytics")

def read_projection(worker):
    canonical=navigation.generate(worker)
    def value(name):
        return json.loads(canonical.split("export const "+name+" = ",1)[1].splitlines()[0].removesuffix(";"))
    return canonical, value("pipelineViews"),value("pipelineLabels"),value("pipelineNavigation"),value("pipelineIcons")

class NavigationTests(unittest.TestCase):
    def test_phase1_projections_match_generator_with_portal_subset(self):
        console=read_projection("console")
        portal=read_projection("portal")
        for worker, projection, expected in (("console",console,CONSOLE_VIEWS),("portal",portal,PORTAL_VIEWS)):
            canonical, views, labels, menus, icons = projection
            self.assertEqual((ROOT/worker/"worker/pipeline-navigation.js").read_text(),canonical)
            self.assertEqual(views,list(expected))
            self.assertEqual(len(menus),20)
            self.assertEqual(set(menus),set(navigation.TERMS))
            self.assertEqual(set(labels),set(menus))
            self.assertEqual(set(icons),set(menus))
            for domain, items in menus.items():
                self.assertEqual([x["id"] for x in items],list(expected))
                self.assertTrue(all(set(x)=={"id","label"} for x in items))
                self.assertEqual(len({x["label"] for x in items}),len(expected))
                self.assertNotIn("Controls",[x["label"] for x in items])
                self.assertEqual(list(icons[domain]),list(expected))
        self.assertEqual(console[2],portal[2])
        for domain,items in portal[3].items():
            self.assertEqual(items,[x for x in console[3][domain] if x["id"] in PORTAL_VIEWS])
            self.assertEqual(portal[4][domain],{key:value for key,value in console[4][domain].items() if key in PORTAL_VIEWS})

    def test_icons_are_complete_distinct_static_svg(self):
        for worker, expected in (("console",CONSOLE_VIEWS),("portal",PORTAL_VIEWS)):
            _, _, _, _, icons = read_projection(worker)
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
            self.assertEqual(len(set(flattened)),20*len(expected))
if __name__=="__main__":
    unittest.main()
