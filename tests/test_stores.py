import os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from scripts import publish_chrome

class ChromeStore(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.package=Path(tmp.name)/'chrome.zip'
        self.package.write_bytes(b'zip')
        env=patch.dict(os.environ,dict(CWS_CLIENT_ID='id',CWS_CLIENT_SECRET='secret',
                                      CWS_REFRESH_TOKEN='refresh',CWS_EXTENSION_ID='a'*32,CWS_PUBLISHER_ID='publisher'))
        env.start()
        self.addCleanup(env.stop)

    def test_polls_async_upload_before_publish(self):
        answers=[dict(access_token='access'),dict(uploadState='IN_PROGRESS'),
                 dict(lastAsyncUploadState='SUCCEEDED'),{}]
        with patch.object(publish_chrome,'request',side_effect=answers) as call,patch('time.sleep'):
            publish_chrome.submit(self.package)
        self.assertEqual(call.call_count,4)
        self.assertEqual(call.call_args_list[1].args[1],b'zip')
        self.assertTrue(call.call_args_list[2].args[0].endswith(':fetchStatus'))
        self.assertTrue(call.call_args_list[-1].args[0].endswith(':publish'))

    def test_failed_upload_stops_publication(self):
        with patch.object(publish_chrome,'request',side_effect=[dict(access_token='access'),dict(uploadState='FAILED')]) as call:
            with self.assertRaises(RuntimeError):publish_chrome.submit(self.package)
        self.assertEqual(call.call_count,2)

