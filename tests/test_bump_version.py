import subprocess
import tempfile
import unittest
from pathlib import Path

BUMP = Path(__file__).resolve().parents[1] / 'scripts' / 'bump_version.py'


class VersionBumpTests(unittest.TestCase):
    def test_bumps_only_version(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'script.user.js'
            path.write_text('// ==UserScript==\n// @version      2.2.9\n// ==/UserScript==\nconst x = 2;\n')
            subprocess.run(['python3', str(BUMP), str(path)], check=True)
            self.assertEqual(path.read_text(), '// ==UserScript==\n// @version      2.2.10\n// ==/UserScript==\nconst x = 2;\n')

    def test_rejects_missing_or_duplicate_version(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'script.user.js'
            for text in ('no version\n', '// @version 2.2\n// @version 2.3\n'):
                path.write_text(text)
                result = subprocess.run(['python3', str(BUMP), str(path)], capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(path.read_text(), text)


if __name__ == '__main__':
    unittest.main()
