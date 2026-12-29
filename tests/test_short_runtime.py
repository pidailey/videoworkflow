"""Short v7 rendering has an independent audio gate and local-only inputs."""
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from pidailey import short_runtime as runtime


class ShortRuntimeTests(unittest.TestCase):
    def test_verified_private_voice_gates_render_and_blocks_stale_or_external_inputs(self):
        from scripts import short_contract
        with TemporaryDirectory() as tmp:
            p=Path(tmp)
            repo=p/"repo";repo.mkdir()
            draft=p/"draft";draft.mkdir()
            paths={name:p/name for name in ("narration.wav","alignment.json","scene.mp4","mix.wav")}
            for name,path in paths.items():path.write_bytes(name.encode())
            h=lambda name:hashlib.sha256(paths[name].read_bytes()).hexdigest()
            d={"draft_sha256":"a"*64,"files":{}}
            v={"draft_sha256":d['draft_sha256'],"audio_sha256":h("narration.wav"),"alignment_sha256":h("alignment.json"),"actual_duration_seconds":40.0}
            run=SimpleNamespace(root=repo,state={"version":7,"format":"short","short_review":{"draft":d}},
              arts={"artifacts":[{"type":"narration","verified":True,"sha256":v['audio_sha256'],"short_contract":v}]},
              short_voice_current=lambda:True)
            data={"draft_dir":draft,"narration_path":paths["narration.wav"],"alignment_path":paths["alignment.json"],"audio":paths["mix.wav"],
                "scenes":[{"id":"scene1","source":paths["scene.mp4"],"seconds":40}],"output":p/"export.mp4"}
            with patch.object(short_contract,"validate_draft",return_value=d),patch.object(short_contract,"validate_voice",return_value=v),patch.object(runtime.wf,"media_probe",return_value=({},40.0)):
                receipt=runtime.check_render_plan(run,data)
                self.assertEqual(receipt["voice"],v)
                self.assertEqual(runtime.check_render_plan(run,data,measured=False),receipt)
                with self.assertRaisesRegex(ValueError,"outside the checkout"):runtime.check_render_plan(run,{**data,"output":repo/"output.mp4"})
                paths["mix.wav"].write_bytes(b"changed mix")
                self.assertNotEqual(runtime.check_render_plan(run,data,measured=False),receipt)
                paths["mix.wav"].write_bytes(b"mix.wav")
                run.short_voice_current=lambda:False
                with self.assertRaisesRegex(ValueError,"Independent assigned-agent"):runtime.check_render_plan(run,data)
                run.short_voice_current=lambda:True
                with self.assertRaisesRegex(ValueError,"does not dispatch"):runtime.check_render_plan(run,{**data,"scenes":[{"id":"provider","seconds":40}]})
                with self.assertRaisesRegex(ValueError,"actual approved narration"):runtime.check_render_plan(run,{**data,"scenes":[{"id":"scene1","source":paths["scene.mp4"],"seconds":32}]})
                paths["alignment.json"].write_text("changed")
                with self.assertRaisesRegex(ValueError,"alignment changed"):runtime.check_render_plan(run,data)
                paths["alignment.json"].write_bytes(b"alignment.json")
                private_source=repo/"source.mp4";private_source.write_bytes(b"synthetic")
                with self.assertRaisesRegex(ValueError,"outside the checkout"):runtime.check_render_plan(run,{**data,"scenes":[{"id":"scene1","source":private_source,"seconds":40}]})
                run.state["version"]=6
                with self.assertRaisesRegex(ValueError,"requires Short v7"):runtime.check_render_plan(run,data)


if __name__=="__main__":unittest.main()
