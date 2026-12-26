import hashlib, io, json, os, tempfile, unittest, zipfile
from pathlib import Path
from unittest.mock import patch
from scripts import build, update

LOCAL='http://127.0.0.1:8787'

class Builds(unittest.TestCase):
    def test_public_settings_only(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{},clear=True):
            f=Path(d)/'.env'
            f.write_text('SNOSKA_PORT=8791\nSNOSKA_TOKEN=private\nSNOSKA_DOMAIN=\n')
            self.assertNotIn('SNOSKA_TOKEN',build.public_settings(f))
            self.assertEqual(build.origin_for(env_file=f),'http://127.0.0.1:8791')
            os.environ['SNOSKA_API_URL']='https://sync.snoska.ru/'
            self.assertEqual(build.origin_for(env_file=f),'https://sync.snoska.ru')
            self.assertEqual(build.origin_for(LOCAL,env_file=f),LOCAL)

    def test_store_rejects_bad_endpoint(self):
        self.assertEqual(build.origin_for('https://sync.snoska.ru',store=True),'https://sync.snoska.ru')
        for origin in ['https://127.0.0.2','https://snoska.test','https://bad-.name',LOCAL,'https://localhost','https://sync.example.org','http://snoska.ru',
                       'https://a@b.ru','https://a.ru/?token=private','https://a.ru/path']:
            with self.subTest(origin=origin),self.assertRaises(ValueError):
                build.origin_for(origin,store=True)

    def test_chrome_worker_changes_with_server(self):
        local=build.manifest(False,origin=LOCAL)['background']['service_worker']
        public=build.manifest(False,origin='https://sync.snoska.ru')['background']['service_worker']
        self.assertNotEqual(local,public)
        self.assertIn(build.version,public)
        self.assertEqual(public,build.manifest(False,origin='https://sync.snoska.ru')['background']['service_worker'])

    def test_manifest(self):
        for ff in [True,False]:
            m=build.manifest(ff,store=True)
            self.assertNotIn('update_url',m)
            self.assertNotIn('dev-reload.js',str(m))
            for icon in m['icons'].values():
                self.assertTrue((build.src/icon).is_file())
            if ff:self.assertIn('dev-reload.js',build.manifest(ff)['background']['scripts'])

def files(v,origin=LOCAL):
    return {'manifest.json':json.dumps({'name':'Сноска','version':v}),
            'config.js':'globalThis.SnoskaAPI='+json.dumps(origin)+';',
            update.MARKER:json.dumps(dict(project=update.PROJECT,version=v,channel='development',browser='chrome',origin=origin))}

class Updates(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.target=self.root/'chrome'
        self.target.mkdir()
        for path,data in files('0.2.9').items():(self.target/path).write_text(data,'utf8')

    def try_install(self,origin=LOCAL,extra=None,bad_digest=False):
        data=io.BytesIO()
        with zipfile.ZipFile(data,'w') as archive:
            for path,value in {**files('0.2.10',origin),**(extra or {})}.items():archive.writestr(path,value)
        name='Snoska-chrome-0.2.10.zip'
        asset=dict(name=name,size=len(data.getvalue()),digest='sha256:'+('0'*64 if bad_digest else hashlib.sha256(data.getvalue()).hexdigest()),
                   browser_download_url='https://github.com/MKritskiy/Snoska/releases/download/v0.2.10/'+name)
        data.seek(0)
        with patch.object(update,'get',return_value=data):
            return update.install('chrome',dict(tag_name='v0.2.10',assets=[asset]),self.root)

    def test_upgrade_preserves_previous(self):
        self.assertIn('updated',self.try_install())
        self.assertEqual(update.inspect(self.target,'chrome')['version'],'0.2.10')
        backup,=self.root.glob('.previous-*')
        self.assertEqual(update.inspect(backup,'chrome')['version'],'0.2.9')

    def test_rejects_tampering(self):
        for kwargs in [dict(origin='https://other.ru'),dict(bad_digest=True),dict(extra={'../unexpected':'x'}),
                       dict(extra={'config.js':'wrong origin;'}),dict(extra={'MANIFEST.JSON':'duplicate'})]:
            with self.subTest(kwargs=kwargs),self.assertRaises(ValueError):self.try_install(**kwargs)
            self.assertEqual(update.inspect(self.target,'chrome')['version'],'0.2.9')
            self.assertEqual(list(self.root.iterdir()),[self.target])

    def test_failed_swap_restores_directory(self):
        replace=os.replace
        def fail(src,dst):
            if src.name=='new':raise PermissionError('busy')
            replace(src,dst)
        with patch.object(update.os,'replace',side_effect=fail),self.assertRaises(PermissionError):
            self.try_install()
        self.assertEqual(update.inspect(self.target,'chrome')['version'],'0.2.9')

    def test_no_downgrade_or_prerelease(self):
        with patch.object(update,'get') as download:
            self.assertEqual(update.install('chrome',dict(tag_name='v0.1.0'),self.root),'already current')
            with self.assertRaises(ValueError):
                update.install('chrome',dict(tag_name='v0.3.0',prerelease=True),self.root)
            download.assert_not_called()
        self.assertFalse(update.safe_origin('https://github.com.other.ru/'))
        self.assertFalse(update.safe_origin('http://github.com/'))

