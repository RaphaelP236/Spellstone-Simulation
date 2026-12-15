"""HTTPS trust for standalone apps, including Macs without Python installed."""
import ssl
import sys
import urllib.request

def opener(*handlers):
    context = ssl.create_default_context()
    try:
        import certifi
    except ImportError:
        if sys.platform == 'darwin':
            raise OSError('The Mac application is missing its bundled HTTPS certificates. Rebuild with requirements-build.txt.') from None
    else:
        context.load_verify_locations(cafile=certifi.where())
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                      urllib.request.HTTPSHandler(context=context), *handlers)
