import urllib.request

from .setup import *

name = 'main'
APP_URL = 'http://127.0.0.1:8723/'


class ModuleMain(PluginModuleBase):
    def __init__(self, P):
        super(ModuleMain, self).__init__(P, name=name)

    def process_menu(self, page, req):
        arg = {'app_status': self.check_app()}
        return render_template(f'{P.package_name}_{name}.html', arg=arg)

    def process_command(self, command, arg1, arg2, arg3, req):
        try:
            if command == 'status':
                return jsonify({'ret': 'success', 'app_status': self.check_app()})
        except Exception as e:
            P.logger.error(f'Exception: {str(e)}')
            P.logger.error(traceback.format_exc())

    def check_app(self):
        try:
            with urllib.request.urlopen(APP_URL, timeout=3) as resp:
                return resp.status == 200
        except Exception:
            return False
