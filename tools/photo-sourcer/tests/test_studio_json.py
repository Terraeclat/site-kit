import json, os, re, shutil, subprocess, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import studio_json as sj  # noqa: E402

CFG = {
    "schema_version": "2.07", "site": "noob-v2", "cloudinary_folder_prefix": "noob/v2", "cloudinary_cloud_name": "demo",
    "repo_path": "D:\\Repos\\noob-district-site", "extra_libraries": ["D:\\Repos\\noob-district-site\\photos\\extra", "E:\\Shared\\Eric Factory"],
    "catalogue": {"manual_base": "C:\\Projects\\26PTU\\NW-Noob-Web\\photos\\galleries", "catalog_file": "catalog.json"},
    "studio": {"enabled": True, "tagger": "chat", "version_prefix": "v2"},
}


class Py(unittest.TestCase):
    def test_projection_has_no_secrets_or_drive_letters(self):
        o = sj.studio_json(CFG, "noob-v2")
        self.assertEqual(o["site"], "noob")
        self.assertEqual(o["cloudName"], "demo")
        self.assertEqual(o["galleryDirs"], ["26PTU/NW-Noob-Web/photos/galleries", "photos/extra", "Shared/Eric Factory"])
        self.assertEqual(o["versionPrefix"], "v2")
        txt = json.dumps(o)
        self.assertNotRegex(txt, r"[A-Za-z]:[\\/]|\\\\")
        self.assertNotIn("key", txt.lower())

    def test_defaults_and_old_config(self):
        old = {"schema_version": "2.06", "site": "x"}
        self.assertFalse(sj.studio_block(old)["enabled"])
        self.assertEqual(sj.studio_block(old)["slots_file"], "photos/slots.json")

    def test_extends_inherits_studio_when_child_has_defaults(self):
        base = dict(CFG, studio={"enabled": True, "gallery_dirs": ["a/b"], "tagger": "api"})
        child = {"site": "noob-v2", "studio": {}}
        r = sj.resolve_extends(child, base)
        self.assertTrue(r["studio"]["enabled"])
        self.assertEqual(sj.studio_block(r)["tagger"], "api")

    def test_cli_not_enabled_and_keep_existing(self):
        d = tempfile.mkdtemp()
        try:
            c = os.path.join(d, "config-a.json")
            json.dump({"site": "a"}, open(c, "w"))
            self.assertEqual(sj.main(["--config", c]), 2)
            json.dump(CFG, open(c, "w"))
            out = os.path.join(d, "photos", "studio.json")
            self.assertEqual(sj.main(["--config", c, "--out", out]), 0)
            first = open(out).read()
            json.dump(dict(CFG, cloudinary_cloud_name="other"), open(c, "w"))
            sj.main(["--config", c, "--out", out])
            self.assertEqual(open(out).read(), first, "existing file kept without --force")
            sj.main(["--config", c, "--out", out, "--force"])
            self.assertIn("other", open(out).read())
        finally:
            shutil.rmtree(d)

    def test_nul_bytes_stripped(self):
        d = tempfile.mkdtemp()
        try:
            c = os.path.join(d, "c.json")
            open(c, "wb").write(json.dumps(CFG).encode() + b"\x00\x00")
            self.assertTrue(sj.load(c)["studio"]["enabled"])
        finally:
            shutil.rmtree(d)


@unittest.skipUnless(shutil.which("node"), "node not installed")
class SettingsPageMatchesPython(unittest.TestCase):
    def js(self, cfg):
        html = open(os.path.join(ROOT, "settings.html"), encoding="utf-8").read()
        seg = re.search(r"// STUDIO-EMIT-BEGIN(.*?)// STUDIO-EMIT-END", html, re.S).group(1)
        code = seg + "\nconsole.log(JSON.stringify(studioJson(%s,'noob-v2')));" % json.dumps(cfg)
        r = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
        return json.loads(r.stdout)

    def test_same_output(self):
        for cfg in (CFG, dict(CFG, studio={"enabled": True, "gallery_dirs": ["C:\\P\\26PTU\\MT-MyTrip\\photos\\galleries"], "tagger": "api"}),
                    {"site": "MyTrip", "cloudinary_folder_prefix": "", "studio": {"enabled": True}}):
            self.assertEqual(self.js(cfg), sj.studio_json(cfg, "noob-v2"))

    def test_page_declares_schema_207_and_studio_card(self):
        html = open(os.path.join(ROOT, "settings.html"), encoding="utf-8").read()
        self.assertNotIn('schema_version:"2.06"', html)
        self.assertIn('id="studio"', html)
        self.assertIn("studio:gatherStudio()", html)
        ex = json.load(open(os.path.join(ROOT, "config.example.json")))
        self.assertEqual(ex["schema_version"], "2.07")
        self.assertFalse(ex["studio"]["enabled"])


if __name__ == "__main__":
    unittest.main()
