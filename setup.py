setting = {
    'filepath': __file__,
    'use_db': False,
    'use_default_setting': False,
    'home_module': 'main',
    'menu': {
        'uri': __package__,
        'name': '스마트4구',
        'list': [
            {
                'uri': 'main',
                'name': '스마트4구 웹앱',
            },
        ]
    },
    'default_route': 'normal',
}

from plugin import *

P = create_plugin_instance(setting)

try:
    from .mod_main import ModuleMain
    P.set_module_list([ModuleMain])
except Exception as e:
    P.logger.error(f'Exception:{str(e)}')
    P.logger.error(traceback.format_exc())
