import json
import os
import unittest
from unittest.mock import patch

from pidailey_workflow import byok_models as bm
from pidailey_workflow.errors import AccessDeniedError, ProtocolError, TransportError


KEY = "fixture-no-real-provider-secret-1234"
PROMPT = "Write a short fictional greeting."


class Client:
    def __init__(self, role="admin"):
        self.role, self.calls = role, 0

    def workspace(self):
        self.calls += 1
        return {"status":"approved", "access":"full", "email":"fixture@example.test", "platform_role":self.role,
                "capabilities":{"use_workspace":True,"view_technical":self.role in ("admin","owner"),
                                "manage_technical":self.role in ("admin","owner"),"manage_admins":self.role=="owner"}}


def response(provider, model):
    if provider == "openai":
        return {"model":model,"service_tier":"default","choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"Hello!"}}],
                "usage":{"prompt_tokens":25,"completion_tokens":10}}
    if provider == "anthropic":
        return {"model":model,"type":"message","role":"assistant","stop_reason":"end_turn", "content":[{"type":"text","text":"Hello!"}],
                "usage":{"input_tokens":25,"output_tokens":10,"service_tier":"standard","speed":"standard"}}
    return {"modelVersion":model,"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[{"text":"Hello!"}]}}],
            "usageMetadata":{"promptTokenCount":25,"totalTokenCount":35,"serviceTier":"standard"}}


class ByokTests(unittest.TestCase):
    def setUp(self):
        self.client=Client();self.calls=[]
        self.patch_env=patch.dict(os.environ,{env:KEY for env in bm.KEY_ENV.values()},clear=True);self.patch_env.start();self.addCleanup(self.patch_env.stop)
        self.mock=patch.object(bm,"_request",side_effect=self.request);self.mock.start();self.addCleanup(self.mock.stop)

    def request(self,provider,model,prompt,key):
        self.assertEqual(key,KEY);self.assertEqual(prompt,PROMPT);self.calls.append((provider,model));return response(provider,model)

    def generate(self,provider="openai",**kw):
        return bm.byok_generate(self.client,provider,bm.BYOK_MODELS[provider][0],PROMPT,confirmed=True,**kw)

    def test_each_explicit_provider_and_exact_usage(self):
        for provider in bm.BYOK_MODELS:
            with self.subTest(provider=provider):
                result=self.generate(provider);self.assertEqual(result["text"],"Hello!");self.assertEqual(result["provider"],provider)
                self.assertTrue(result["provider_billing_possible"]);self.assertTrue(result["human_review_required"])
                self.assertEqual(result["usage"],{"input_tokens":25,"output_tokens":10});self.assertNotIn(KEY,json.dumps(result));self.assertNotIn("fixture@example.test",json.dumps(result))
        self.assertEqual(len(self.calls),3);self.assertEqual(self.client.calls,9)

    def test_no_billing_without_consent_or_authority(self):
        model=bm.BYOK_MODELS["openai"][0]
        with self.assertRaises(ValueError):bm.byok_generate(self.client,"openai",model,PROMPT)
        with self.assertRaises(ValueError):bm.byok_generate(self.client,"openai","auto",PROMPT,confirmed=True)
        with self.assertRaises(ValueError):bm.byok_generate(self.client,"unknown",model,PROMPT,confirmed=True)
        with self.assertRaises(ValueError):bm.byok_generate(self.client,"openai",model,"x"*4097,confirmed=True)
        with self.assertRaises(ValueError):bm.byok_generate(self.client,"openai",model,"secret "+KEY,confirmed=True)
        self.client.role="user"
        with self.assertRaises(AccessDeniedError):self.generate()
        self.client.role="owner";del os.environ[bm.KEY_ENV["openai"]];os.environ["OPENAI_API_KEY"]=KEY
        with self.assertRaises(ValueError):self.generate()
        self.assertEqual(self.calls,[])

    def test_revocation_between_checks(self):
        prior=self.client.workspace
        def revoked():
            if self.client.calls:self.client.role="user"
            return prior()
        self.client.workspace=revoked
        with self.assertRaises(AccessDeniedError):self.generate()
        self.assertEqual(self.calls,[])

    def test_bad_provider_responses_fail_closed(self):
        self.mock.stop()
        examples=[]
        for provider,models in bm.BYOK_MODELS.items():
            model=models[0];r=response(provider,model);r["modelVersion" if provider=="google" else "model"]="different-model";examples.append((provider,model,r))
        provider="openai";model=bm.BYOK_MODELS[provider][0];r=response(provider,model);r["choices"][0]["message"]["tool_calls"]=[{}];examples.append((provider,model,r))
        r=response(provider,model);r["choices"][0]["message"]["content"]=KEY;examples.append((provider,model,r))
        r=response(provider,model);r["usage"]["completion_tokens"]=2000;examples.append((provider,model,r))
        provider="anthropic";model=bm.BYOK_MODELS[provider][0];r=response(provider,model);r["content"].append({"type":"tool_use","id":"fixture"});examples.append((provider,model,r))
        provider="google";model=bm.BYOK_MODELS[provider][0];r=response(provider,model);r["candidates"][0]["content"]["parts"].append({"functionCall":{"name":"fixture"}});examples.append((provider,model,r))
        for provider,model,result in examples:
            with self.subTest(provider=provider),patch.object(bm,"_request",return_value=result) as call:
                with self.assertRaises(ProtocolError) as err:bm.byok_generate(self.client,provider,model,PROMPT,confirmed=True)
                self.assertEqual(call.call_count,1);self.assertNotIn(KEY,str(err.exception))


class TransportTests(unittest.TestCase):
    def test_official_tls_contract_no_proxy_redirect_retry_or_tools(self):
        for provider,models in bm.BYOK_MODELS.items():
            model=models[0];test=self
            class Response:
                status=302
            class Connection:
                sock=None
                def __init__(self,host,port,**kw):
                    test.assertEqual(host,{"openai":"api.openai.com","anthropic":"api.anthropic.com","google":"generativelanguage.googleapis.com"}[provider]);test.assertEqual(port,443);test.assertTrue(kw["context"].check_hostname)
                def request(self,method,path,*,body,headers):
                    test.assertEqual(method,"POST");test.assertEqual(path,{"openai":"/v1/chat/completions","anthropic":"/v1/messages","google":"/v1beta/models/"+model+":generateContent"}[provider]);test.assertNotIn(KEY,path);test.assertNotIn(KEY,body.decode());test.assertNotIn("Cookie",headers)
                    data=json.loads(body);test.assertFalse(set(data)&{"tools","functions","web_search_options","cachedContent","previous_response_id"})
                    if provider=="openai":test.assertEqual(headers["Authorization"],"Bearer "+KEY);test.assertEqual(data["max_completion_tokens"],1024);test.assertFalse(data["store"])
                    elif provider=="anthropic":test.assertEqual(headers["x-api-key"],KEY);test.assertEqual(data["max_tokens"],1024)
                    else:test.assertEqual(headers["x-goog-api-key"],KEY);test.assertEqual(data["generationConfig"]["maxOutputTokens"],1024)
                def getresponse(self):return Response()
                def close(self):pass
            with self.subTest(provider=provider),patch.object(bm.http.client,"HTTPSConnection",side_effect=Connection) as transport:
                with self.assertRaises(TransportError) as err:bm._request(provider,model,PROMPT,KEY)
                self.assertNotIn(KEY,str(err.exception));self.assertEqual(transport.call_count,1)


if __name__=="__main__":unittest.main()
