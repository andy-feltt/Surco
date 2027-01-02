"""Prueba HTTP de caja negra. Ejecutar con --live para descargar Discovery (CC BY)."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib
import hmac
import json
import base64
import struct
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

SERVER = Path(__file__).resolve().parent.parent / "Servidor" / "SurcoServidor.exe"


def verify_lyrics(http):
    """La letra y su ajuste se replican como una sola edición por canción."""
    endpoint = "/sync/lyrics/"
    track = "pc0123456789abcdef"
    path = endpoint + track
    initial = {"source": "Archivo", "offset": 0, "revision": 1, "version": 1731234567890,
               "instrumental": False, "lines": [{"ms": 100, "text": "♪"}, {"ms": 5000, "text": "El mar"}]}

    def lyrics():
        return http("/sync", {"tracks": {}})["lyrics"]

    def put(doc):
        assert http(path, doc, method="PUT") == {"ok": True}

    http(path, expected=401, code="invalid")
    http(path, initial, method="PUT", expected=401, code="invalid")
    http(endpoint + "demo4", initial, method="PUT", expected=400)
    http(endpoint + "..%2Fclave.txt", expected=400)
    http(path, expected=404)
    assert not lyrics()
    assert http(endpoint + "demo1", initial, method="PUT") == {"ok": True}
    assert http(endpoint + "demo1") == initial
    put(initial)
    assert http(path) == initial
    assert lyrics()[track] == {"version": initial["version"], "revision": 1}
    delayed = dict(initial, offset=500, revision=12, version=initial["version"]+1)
    tied = dict(delayed, offset=-1000, revision=13)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(put, [delayed, tied, initial]))
    put(delayed)
    assert http(path) == tied
    assert lyrics()[track] == {"version": delayed["version"], "revision": 13}
    bad_line = {"ms": 400, "text": "Error"}
    for bad in ({"version": 0}, {"version": 2**53}, {"revision": -1}, {"revision": 2**32}, {"offset": -30001},
                {"source": "ruta"}, {"lines": []}, {"lines": [bad_line, initial["lines"][0]]},
                {"lines": [bad_line] * 1501}, {"lines": [dict(bad_line, text="a" * 262145)]},
                {"lines": [dict(bad_line, text="texto\x00")]}, {"lines": [dict(bad_line, ms=86400001)]}):
        http(path, dict(tied, **bad), method="PUT", expected=400)
    http(path, b"{}"+b" "*(2*1024*1024), method="PUT", expected=413)
    assert http(path) == tied
    # Dos importaciones independientes, primero una letra LRC de PC,
    # después una letra de texto plano importada en el móvil.
    alias = "a3bc26ab-1872-484d-aefe-c378886631cf"
    other = "b3bc26ab-1872-484d-aefe-c378886631cf"
    original = http("/sync/audio/" + track)
    assert http("/sync/audio/" + alias, original)["stored"]
    assert http("/sync/audio/" + other, (SERVER.parent.parent / "demo/demo2.opus").read_bytes())["stored"]
    item = {"name":"Igual","artist":"El mismo","version":1,"favorite":False,"genre":"Jazz"}
    merged = http("/sync", {"tracks":{alias:item,other:item}})
    assert merged["tracks"][alias]["genre"] == "Jazz"
    assert merged["lyrics"][alias] == merged["lyrics"][track]
    assert other not in merged["lyrics"]
    assert http(endpoint+alias)==tied
    text = dict(tied, offset=0, version=tied["version"]+10, lines=[dict(ms=-1,text="Verso importado")])
    assert http(endpoint+alias,text,method="PUT")["ok"]
    assert lyrics()[track]["version"]==text["version"] and http(path)==text
    print("Letras manuales LRC y TXT, copias idénticas, ajustes y conflictos correctos.")


def verify_stats(http):
    def snapshot(prefix, label, ms):
        return {"id":prefix*32,"label":label,"version":2,
                "tracks":{"demo1":{"title":"Marea","artist":"Isla","genre":"Rock","ms":ms,"plays":1,"skips":0}},
                "hours":[0]*23+[ms],"months":{"2026-11":{"demo1":{"ms":ms,"plays":1}}}}
    pc = snapshot("a","Windows",33000)
    mobile = snapshot("b","Android",32000)
    tv = snapshot("c","LG webOS",31000)
    ep = "/sync/stats"
    http(ep,pc,expected=401,code="invalid")
    assert http(ep,pc)=={"devices":[]}
    assert http(ep,mobile)=={"devices":[pc]}
    assert http(ep,mobile)=={"devices":[pc]}
    assert http(ep,dict(mobile,version=1,hours=[0]*24))=={"devices":[pc]}
    assert http(ep,tv)=={"devices":[pc,mobile]}
    assert http(ep,pc)=={"devices":[mobile,tv]}
    for invalid in [dict(pc,id="../archivo"),dict(pc,version=-1),dict(pc,hours=[0]*23),dict(pc,months={"2026-13":{}})]:
        http(ep,invalid,expected=400)
    print("Estadísticas de tres equipos sin duplicados ni retrocesos de versión.")

def verify_sync(http, data):
    """Dos bibliotecas y una caché de descargas. No requiere acceso a Internet."""
    demos = Path(__file__).resolve().parent.parent / "demo"
    first = (demos / "demo1.opus").read_bytes()
    second = (demos / "demo2.opus").read_bytes()
    pc = "pc0123456789abcdef"
    phone = "f5bc26ab-1872-484d-aefe-c378886631cf"
    yt = "yt0011223344556677889900"
    cache = Path(data) / "Audio"
    endpoint = "/sync/audio/"
    fav = {"version": 1722222222222, "favorite": True, "name": "Una canción"}
    saved = {"version": fav["version"] + 1, "favorite": False, "name": "Una canción"}

    def catalog(tracks):
        return http("/sync", {"tracks": tracks})

    http("/sync", {"tracks": {}}, expected=401, code="invalid")
    http(endpoint + pc, expected=401, code="invalid")
    http(endpoint + pc, b"", expected=401, code="invalid")
    http("/sync", {"tracks": {"../clave.txt": fav}}, expected=400)
    http("/sync", b"{}" + b" " * (8 * 1024 * 1024), method="POST", expected=413)
    http(endpoint + "..%2Fclave.txt", expected=400)
    http(endpoint + pc, b"", expected=413, length=512 * 1024 * 1024 + 1)
    http(endpoint + "demo1", expected=400)
    http(endpoint + "demo1", b"bad", expected=400)
    http(endpoint + pc, first[:512], expected=400)
    http(endpoint + pc, first[:200] + b"corrupt" + first[207:], expected=400)
    http(endpoint + pc, expected=404)
    assert not list(cache.glob("*.part"))

    info = catalog({pc: fav, "demo1": fav})
    assert info["upload"] == [pc]
    assert set(info["tracks"]) == {"demo1", "demo2", "demo3"}
    assert info["tracks"]["demo1"] == fav
    assert http(endpoint + pc, first) == {"ok": True, "stored": True}
    assert http(endpoint + pc, second) == {"ok": True, "stored": False}
    assert http(endpoint + pc) == first
    assert catalog({})["tracks"][pc] == fav
    # Los dos clientes intentan publicar simultáneamente el mismo identificador.
    with ThreadPoolExecutor(max_workers=2) as workers:
        futures = [workers.submit(http, endpoint + phone, content) for content in (first, second)]
        assert sorted(f.result()["stored"] for f in futures) == [False, True]
    assert http(endpoint + phone) in (first, second)
    assert catalog({phone: fav, pc: saved})["upload"] == []
    assert catalog({pc: fav})["tracks"][pc] == saved
    tied = dict(saved, favorite=True)
    assert catalog({pc: tied})["tracks"][pc] == tied
    assert catalog({pc: saved})["tracks"][pc] == tied
    assert json.loads(Path(data, "catalogo.json").read_bytes())["tracks"][pc] == tied
    # Un cliente con una favorita anterior puede aportar la onda al catálogo.
    wave = [10, 100] + list(range(25, 57))
    assert catalog({pc: dict(fav, wave=wave)})["tracks"][pc] == tied
    assert http("/sync", {"tracks": {}, "waves": True})["tracks"][pc] == dict(tied, wave=wave)
    newer = dict(saved, version=tied["version"] + 1)
    assert catalog({pc: newer})["tracks"][pc] == newer
    assert catalog({pc: dict(newer, wave=[4])})["tracks"][pc] == newer
    assert http("/sync", {"tracks": {}, "waves": True})["tracks"][pc] == dict(newer, wave=wave)
    # El audio preparado por /jobs pertenece a la misma caché.
    (cache / f"{yt}.opus").write_bytes(first)
    assert yt not in catalog({})["tracks"]  # La caché antigua no se publica por sí sola.
    assert catalog({yt: fav})["upload"] == []
    assert yt in catalog({})["tracks"]
    assert http("/audio/" + yt) == http(endpoint + yt) == first
    assert not list(cache.glob("*.part"))
    print("Sincronización local, favoritos, subidas concurrentes, descargas y límites correctos.")


def verify_tv(base, key, http):
    """Probar un cliente webOS sin permitir el acceso desde cualquier página."""
    track = "pc0123456789abcdef"
    audio = "/tv/audio/" + track
    play = "/tv/play/" + track
    lyrics = "/sync/lyrics/" + track

    def preflight(path, method, origin="null", headers="content-type,x-surco-key", allowed=True):
        req = urllib.request.Request(base + path, method="OPTIONS", headers={
            "Origin": origin, "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
            "Access-Control-Request-Private-Network": "true",
        })
        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                assert allowed and response.status == 204
                assert response.headers["Access-Control-Allow-Origin"] == origin
                assert response.headers["Access-Control-Allow-Methods"] == method
                field = "Range" if path.startswith("/tv/stream/") else "X-Surco-Key"
                assert field in response.headers["Access-Control-Allow-Headers"]
                assert response.headers["Access-Control-Allow-Private-Network"] == "true"
                assert not response.headers.get("Access-Control-Allow-Credentials")
                assert not response.read()
        except urllib.error.HTTPError as exc:
            assert not allowed and exc.code == 403, (path, origin, exc)
            assert not exc.headers.get("Access-Control-Allow-Methods")

    for origin in ["null", "file://", "file://app.surco.tv", "file://app.surco.tv-webos"]:
        preflight("/health", "GET", origin, "X-Surco-Key")
    preflight("/sync", "POST")
    preflight("/sync/stats", "POST")
    preflight(lyrics, "GET")
    preflight(lyrics, "PUT")
    preflight(audio, "GET")
    preflight("/tv/cover/" + track, "GET")
    http("/tv/cover/" + track, expected=401, code="invalid")
    http("/tv/cover/" + track, expected=404)
    http("/tv/cover/..%2Fclave.txt", expected=400)
    # Una portada PNG mínima en un Opus distinto comprueba el recorrido completo.
    png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X91sAAAAASUVORK5CYII=")
    picture = struct.pack(">II",3,9) + b"image/png" + struct.pack(">IIIIII",0,1,1,16,0,len(png)) + png
    tagged = subprocess.check_output(["ffmpeg", "-nostdin", "-loglevel", "error", "-i",
        str(SERVER.parent.parent / "demo" / "demo1.opus"), "-c:a", "copy", "-metadata",
        "METADATA_BLOCK_PICTURE=" + base64.b64encode(picture).decode(), "-f","opus","pipe:1"])
    art_id = "pcdeaddeaddeadfeed"
    http("/sync/audio/" + art_id, tagged)
    req = urllib.request.Request(base + "/tv/cover/" + art_id, headers={"X-Surco-Key":key,"Origin":"null"})
    with urllib.request.urlopen(req, timeout=10) as response:
        assert response.headers["Content-Type"]=="image/png" and response.read()==png
        assert response.headers["Access-Control-Allow-Origin"]=="null"
    preflight(play, "POST")
    preflight(play, "GET", allowed=False)
    preflight(play, "POST", headers="range", allowed=False)
    preflight(play, "POST", origin="https://example.org", allowed=False)
    preflight(audio, "PUT", allowed=False)
    preflight("/sync/audio/" + track, "GET", allowed=False)
    preflight("/jobs", "POST", allowed=False)
    preflight("/sync", "POST", origin="https://example.org", allowed=False)
    preflight("/sync", "POST", origin="file://app.surco.tv.invalid", allowed=False)
    preflight("/sync", "POST", headers="Authorization, x-surco-key", allowed=False)
    preflight("/sync", "POST", headers="content-type", allowed=False)
    http(audio, expected=401, code="invalid")
    http(play, method="POST", expected=401, code="invalid")
    http("/tv/play/..%2Fclave.txt", method="POST", expected=400)
    http("/tv/play/pc0000000011111111", method="POST", expected=404)
    http("/tv/audio/..%2Fclave.txt", expected=400)
    http("/tv/audio/pc0000000011111111", expected=404)
    req = urllib.request.Request(base + audio, headers={"Origin": "null", "X-Surco-Key": key})
    with urllib.request.urlopen(req, timeout=60) as res:
        assert res.headers["Access-Control-Allow-Origin"] == "null"
        assert res.headers.get_content_type() == "audio/mpeg"
        assert res.headers["Cache-Control"] == "no-store"
        mp3 = res.read()
    assert 1_800_000 < len(mp3) < 1_920_000 and mp3[:2] == b"\xff\xfb"
    # El permiso solo se solicita en la aplicación. La TV usa después HTTP
    # normal, con peticiones de intervalos y sin X-Surco-Key en ningún GET.
    req = urllib.request.Request(base + play, method="POST",
                                 headers={"Origin": "file://app.surco.tv", "X-Surco-Key": key})
    with urllib.request.urlopen(req, timeout=60) as res:
        assert res.headers["Access-Control-Allow-Origin"] == "file://app.surco.tv"
        assert res.headers["Cache-Control"] == "no-store"
        stream = json.load(res)["path"]
    assert re.fullmatch(r"/tv/stream/[0-9a-f]{32}\.mp3", stream) and key not in stream
    preflight(stream, "GET", headers="range")
    preflight(stream, "HEAD", headers="Range")
    preflight(stream, "PUT", headers="range", allowed=False)
    preflight(stream, "GET", headers="Authorization", allowed=False)
    for wrong in [stream[:-4], stream + ".mp3", "/tv/stream/no-existe.mp3"]:
        try:
            urllib.request.urlopen(base + wrong, timeout=10).close()
            raise AssertionError("Se aceptó un permiso incorrecto")
        except urllib.error.HTTPError as exc:
            assert exc.code == 401
    # Ni siquiera el código de la PC convierte un permiso inválido en válido.
    http("/tv/stream/0.mp3", expected=401)

    def read(method="GET", byte_range=None, status=200, expected=None):
        headers = {"Origin": "null"}
        if byte_range:
            headers["Range"] = byte_range
        request = urllib.request.Request(base + stream, headers=headers, method=method)
        try:
            result = urllib.request.urlopen(request, timeout=10)
        except urllib.error.HTTPError as exc:
            result = exc
        with result:
            assert result.status == status, (result.status, status)
            assert result.headers["Access-Control-Allow-Origin"] == "null"
            assert result.headers["Cache-Control"] == "no-store"
            assert result.headers["Accept-Ranges"] == "bytes"
            assert result.headers.get_content_type() == "audio/mpeg"
            body = mp3 if expected is None else mp3[expected]
            assert int(result.headers["Content-Length"]) == len(body)
            received = result.read()
            assert received == (b"" if method == "HEAD" else body)
            if status == 206:
                assert result.headers["Content-Range"] == f"bytes {expected.start}-{expected.stop-1}/{len(mp3)}"
            elif status == 416:
                assert result.headers["Content-Range"] == f"bytes */{len(mp3)}"
            else:
                assert not result.headers.get("Content-Range")
            return received

    read("HEAD")
    read("HEAD", "bytes=0-1", 206, slice(0, 2))
    read()
    read("GET", "bytes=0-0", 206, slice(0, 1))
    read("GET", "bytes=32768-", 206, slice(32768, len(mp3)))
    read("GET", "bytes=-17", 206, slice(len(mp3)-17, len(mp3)))
    read("GET", "bytes=32-999999999", 206, slice(32, len(mp3)))
    for bad in (f"bytes={len(mp3)}-", "bytes=-0", "bytes=2-1", "bytes=0-1,3-4"):
        read("GET", bad, 416, slice(0, 0))

    # También se comprueban saltos simultáneos y la decodificación de los
    # bytes reunidos de varias respuestas parciales.
    with ThreadPoolExecutor(max_workers=3) as pool:
        chunks = [pool.submit(read, "GET", f"bytes={a}-{b-1}", 206, slice(a, b))
                  for a, b in [(0, 24000), (24000, 200000), (200000, len(mp3))]]
        mp3 = b"".join(task.result() for task in chunks)
    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0", "-t", "1", "-ar", "48000",
         "-ac", "2", "-f", "s16le", "pipe:1"],
        check=True, input=mp3, stdout=subprocess.PIPE, timeout=30,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    assert len(pcm) == 192000 and any(pcm)
    original = Path(__file__).resolve().parent.parent / "demo/demo1.opus"
    assert http("/sync/audio/" + track) == original.read_bytes()
    print("webOS, CORS, permisos, HEAD, Range, MP3 y conservación de Opus correctos.")


def run():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        base = "http://127.0.0.1:" + str(sock.getsockname()[1])

    with tempfile.TemporaryDirectory(prefix="surco-prueba-") as data:
        env = dict(os.environ, SURCO_IP="127.0.0.1", SURCO_PORT=base.rsplit(":", 1)[1],
                   SURCO_DATA=data, SURCO_OCULTO="1")
        env.pop("SPOTIFY_ACCESS_TOKEN", None)
        proc = subprocess.Popen([str(SERVER)], env=env, stdout=subprocess.DEVNULL,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            for _ in range(150):
                if proc.poll() is not None:
                    raise RuntimeError(f"Inicio fallido, código {proc.returncode}.")
                if Path(data, "clave.txt").is_file():
                    try:
                        with socket.create_connection(("127.0.0.1", int(env["SURCO_PORT"])), timeout=1):
                            break
                    except OSError:
                        pass
                time.sleep(0.1)
            key = Path(data, "clave.txt").read_text()

            def http(path, body=None, expected=200, code=key, method=None, length=None):
                binary = isinstance(body, bytes)
                method = method or ("PUT" if binary else None)
                payload = body if binary or body is None else json.dumps(body).encode()
                audio = method == "PUT" and path.startswith("/sync/audio/")
                headers = {"X-Surco-Key": code,
                           "Content-Type": "audio/ogg" if audio else "application/json"}
                if length is not None:
                    headers["Content-Length"] = str(length)
                req = urllib.request.Request(base + path, data=payload, headers=headers, method=method)
                try:
                    with urllib.request.urlopen(req, timeout=10) as response:
                        assert response.status == expected
                        if response.headers.get_content_type() == "audio/ogg":
                            return response.read()
                        return json.load(response)
                except urllib.error.HTTPError as error:
                    assert error.code == expected, str(error)
                    assert json.load(error)["error"]

            health = http("/health")
            assert health["name"]=="Surco" and health["ok"]
            assert all(health[k]==1 for k in ("sync","lyrics","tv","tvStream","tvCover","stats"))
            with urllib.request.urlopen(base+"/discover",timeout=3) as res:
                identity = json.load(res)
            assert len(identity["serverId"])==32 and identity["serverId"]==health["serverId"]
            assert "key" not in identity and "proof" not in identity
            nonce="ba"*16
            answer=http("/discover?nonce="+nonce, code="invalid")
            msg=f"SURCO/1 {nonce} {answer['ip']} {answer['port']}"
            assert hmac.compare_digest(answer["proof"],hmac.new(key.encode(), msg.encode(), hashlib.sha256).hexdigest())
            http("/discover?nonce=no", expected=400, code="invalid")
            verify_stats(http)
            for path in ["/health", "/jobs/a", "/audio/a"]:
                http(path, expected=401, code="invalid")
            http("/jobs", {"url": "https://youtu.be/abcdefghijk"}, 401, "invalid")
            http("/jobs", {"url": "http://127.0.0.1:80"}, 400)
            http("/audio/..%2Fclave.txt", expected=400)
            http("/jobs/missing", expected=404)
            print("Conexión local, autenticación y validación correctas.")
            verify_sync(http, data)
            verify_lyrics(http)
            verify_tv(base, key, http)
            if "--live" in sys.argv:
                # Scott Buckley, Discovery, CC BY 4.0. Prueba temporal sin redistribución.
                for _ in range(2):
                    job = http("/jobs", {"url": "https://youtu.be/V1S1IfoX8Yg"})["id"]
                    for _ in range(360):
                        status = http("/jobs/" + job)
                        if status["status"] in ("done", "error"):
                            break
                        time.sleep(0.5)
                    assert status["status"] == "done", status
                    assert status["total"] == 1
                    item = status["items"][0]
                    assert item["status"] == "ready" and "Discovery" in item["title"]
                    audio = http("/audio/" + item["id"])
                    assert audio.startswith(b"OggS") and b"OpusHead" in audio[:128]
                    assert b"OpusTags" in audio and b"Discovery" in audio
                    assert b"METADATA_BLOCK_PICTURE=" in audio
                    print(f"Opus con etiquetas y portada, {len(audio)} bytes. {item['message']}")
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__ == "__main__":
    run()
