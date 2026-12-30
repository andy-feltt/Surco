"""Tres piezas originales de Surco. Requiere Python, NumPy, SciPy y FFmpeg con libopus.

Ejecuta python extras/componer.py para volver a generar los audios de demo/.
Todos los instrumentos se sintetizan aquí, sin muestras ni conexiones de red.
"""
from functools import lru_cache
from pathlib import Path
import math
import re
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).parent / ".synth"))
import numpy as np
from scipy.signal import butter, sosfilt, oaconvolve

DIRECTORIO = Path(__file__).resolve().parents[1] / "demo"
SR = 48000
TAU = math.tau
sin, exp = np.sin, np.exp


def segundos(d):
    return np.arange(round(SR * d)) / SR


def tono(n):
    if isinstance(n, int):
        return n
    return 12 * (1 + int(n[-1])) + "C D EF G A B".index(n[0]) + n.count("#") - n.count("b")


def filtrar(x, f, modo="lowpass"):
    return sosfilt(butter(2, f, btype=modo, fs=SR, output="sos"), x, axis=0).astype("f")


def ruido(azar, t, lo, hi):
    r = filtrar(azar.normal(size=len(t)), [lo, hi], "bandpass")
    return r / r.std()


@lru_cache(maxsize=144)
def muestra(tipo, midi, largo, variante):
    azar = np.random.default_rng(199 * midi + variante * 7 + 4096)
    t = segundos(largo)
    f = 440 * 2 ** ((midi - 69) / 12)
    p = TAU * t * f
    if tipo == "bombo":
        x = sin(TAU * (51 * t + 2.9 * (1 - exp(-64*t)) + .52*(1-exp(-360*t))))
        x = np.tanh(1.6*x)*exp(-9*t) + .12 * ruido(azar,t,1600,4500)*exp(-245*t)
    elif tipo == "caja":
        x = (.73 * sin(TAU*(186*t+.32*(1-exp(-94*t)))) + .3*sin(337*TAU*t))*exp(-25*t)
        x += .42 * ruido(azar,t,1150,8300)*exp(-16*t)
        for s in [.008, .017, .028]:
            x += .25 * ruido(azar,t,840,3800) * exp(-135*np.maximum(0,t-s))*(t>s)
    elif tipo == "aro":
        x = (.88*sin(TAU*501*t)+.6*sin(TAU*834*t)+.34*sin(TAU*1720*t))*exp(-64*t)
        x += .38 * ruido(azar,t,1400,6900)*exp(-170*t)
    elif tipo in ("charles", "abierto", "arena"):
        a = .008 if tipo == "arena" else .0005
        d = {"charles":48, "abierto":10, "arena":35}[tipo]
        x = ruido(azar,t,4500+variante*240,12900)*(1-exp(-t/a))*exp(-d*t)
    elif tipo == "aire":
        x = ruido(azar,t,440,6200) * sin(math.pi*t/largo)**2
    elif tipo == "conga":
        x = (sin(p+.42*(1-exp(-85*t))) + .25*sin(1.57*p))*exp(-14*t)
        x += .2 * ruido(azar,t,850,7100)*exp(-90*t)
    elif tipo == "bajo":
        ph = p+.11*(1-exp(-110*t))
        x = np.tanh(1.05*sin(ph)+.37*sin(2*ph)*exp(-3*t)+.23*sin(3*ph)*exp(-8*t))
        x *= (1-exp(-300*t))*exp(-.88*t)
    elif tipo == "moog":
        ph = p - .36*(1-exp(-120*t))
        x = np.tanh(1.1*sin(ph) + sum(.92/k*sin(k*ph)*exp(-k*3*t) for k in range(2,12)))
        x *= (1-exp(-520*t))*exp(-1.4*t)
    elif tipo == "teclas":
        x = sin(p + .43 * exp(-5*t) * sin(2.008*p) + .18*exp(-19*t)*sin(6.98*p))
        x += .2*sin(2.002*p)*exp(-2.2*t) + .09*sin(4.016*p)*exp(-8*t)
        x *= (1-exp(-400*t)) * exp(-.94*t) * (.92 + .08*sin(TAU*4.6*t))
    elif tipo == "cuerdas":
        # Pequeñas diferencias de afinación y fase entre las dos capas.
        p = p + variant_phase(variante, t)
        x = sum(sin(k*p+.3*k)/k**1.45 for k in range(1,7))
        x += .72*sum(sin(k*p*1.003+1.6)/k**1.45 for k in range(1,5))
        x *= (1-exp(-4*t))*(.77+.19*sin(1.8*t+variante))*.62
    elif tipo == "vidrio":
        x = sin(p + .34*sin(3.003*p)*exp(-12*t)) + .32*sin(2*p)*exp(-5*t)
        x += .18*sin(4.016*p)*exp(-8*t) + .14*sin(5.48*p)*exp(-15*t)
        x *= (1-exp(-730*t))*exp(-3.4*t)
    elif tipo == "pulso":
        x = sum(sin(k*p) * exp(-(3*k+2)*t)/k for k in range(1,9))
        x += .35*sin(2.003*p)*exp(-9*t)
        x *= 1-exp(-800*t)
    elif tipo == "solista":
        p = p - .74*(1-exp(-49*t)) + .19*sin(TAU*5.08*t)*(1-exp(-4*t))
        x = sum((sin(k*p)+.7*sin(k*p*1.0033+1.3))/k**1.39 for k in range(1,9))*.58
        x *= (1-exp(-94*t))*(.77+.23*exp(-5*t))
    elif tipo == "nylon":
        # Cuerda pulsada a 1/5 de su longitud. Las frecuencias altas se apagan antes.
        x = sum(sin(k*math.pi*.21)*sin(k*math.pi*.44)*sin(k*p*(1+.000014*k*k))
                * exp(-(1.05+.7*k)*t)/k**.87 for k in range(1, min(19, int(16000/f))))
        x += .062 * ruido(azar,t,760,6000)*exp(-79*t)
        x *= (1-exp(-950*t))*1.5
    elif tipo == "marimba":
        x = sin(p) + .46*sin(3.988*p)*exp(-18*t) + .15*sin(9.4*p)*exp(-36*t)
        x += .1*ruido(azar,t,260,2400)*exp(-155*t)
        x *= (1-exp(-770*t))*exp(-4.1*t)
    else:
        raise ValueError(tipo)
    return x.astype("f")


def variant_phase(v, t):
    return .23*sin(TAU*.59*t+v) + .77*v


class Sesion:
    def __init__(self, bpm, compases, semilla, swing, bombeo):
        self.pulso = 60/bpm
        self.swing = swing
        self.azar = np.random.default_rng(semilla)
        forma = (round((compases*4*self.pulso+2.4)*SR), 2)
        self.ritmo, self.musica, self.sala = [np.zeros(forma, "f") for _ in range(3)]
        self.bombeo = bombeo * exp(-13*segundos(.5))
        self.ganancia = np.ones(forma[0], "f")

    def nota(self, tipo, beat, nota, duracion, vol, pan=0, envio=.1, eco=0):
        move = self.swing if round(beat*4) % 2 else 0
        jitter = self.azar.normal(0,.001 if tipo in ("bombo","moog") else .005)
        start = round((.044 + (beat+move)*self.pulso+jitter)*SR)
        if start < 0 or start >= len(self.ritmo):
            return
        percussion = tipo in ("bombo","aro","charles","caja","conga","abierto","arena","aire")
        if tipo == "bombo":
            g = self.ganancia[start:start+len(self.bombeo)]
            g[:] = np.minimum(g, 1-self.bombeo[:len(g)])
        dur = duracion*self.pulso
        release = {"cuerdas":.76,"teclas":.34,"solista":.17,"nylon":.095,
                   "vidrio":.27,"marimba":.25}.get(tipo,.032)
        v = int(self.azar.integers(5)) if percussion or tipo=="cuerdas" else 0
        largo = math.ceil((dur+release)*4)/4
        x = muestra(tipo,tono(nota),largo,v)[:round((dur+release)*SR)].copy()
        n = round(release*SR)
        x[-n:] *= np.linspace(1,0,n,dtype="f")**2
        x[:25] *= np.linspace(0,1,25)
        x *= vol * self.azar.uniform(.94,1.03)
        samp = x[:,None] * np.sqrt(np.array([(1-pan)*.5,(1+pan)*.5],"f"))
        dest = self.ritmo if percussion else self.musica
        for k in range(4 if eco else 1):
            pos = start + round(k*.75*self.pulso*SR)
            block = dest[pos:pos+len(samp)]
            block += samp[:len(block)]
            if envio:
                self.sala[pos:pos+len(block)] += envio * samp[:len(block)]
            if eco:
                samp = filtrar(samp[:,::-1], 3500)*eco

    def acorde(self, tipo, beat, acorde, duracion, vol, centro=0, apertura=.33):
        for i,n in enumerate(acorde):
            self.nota(tipo,beat+.016*i,n,duracion,vol,centro+apertura*(2*i/(len(acorde)-1)-1),.24)

    def frase(self, tipo, beat, notas, volumen, eco, pan=.06):
        for pos, nota, largo in notas:
            self.nota(tipo,beat+pos,nota,largo,volumen,pan,.32,eco)

    def golpe(self, tipo, beat, volumen, pan=0):
        self.nota(tipo, beat, 0, .93 if tipo in ("bombo","abierto","caja") else .35,
                  volumen,pan,0 if tipo=="bombo" else .13)

    def guardar(self, numero, titulo, artista):
        t = segundos(2.3)
        for i in range(2):
            ir = ruido(self.azar,t,340,5400)*exp(-3.4*t)
            ir[t<.027] = 0
            ir /= np.linalg.norm(ir)
            send = self.sala[:,i]+.4*self.sala[:,1-i]
            self.musica[:,i] += oaconvolve(send,ir.astype("f"))[:len(send)]*.79
        self.musica *= self.ganancia[:,None]
        self.musica += self.ritmo
        x = filtrar(self.musica, 28, "highpass")
        x = np.tanh(x*.97)
        x[-2*SR:] *= np.linspace(1,0,2*SR)[:,None]**2
        raw = x.astype("<f4").tobytes()
        ff = ["ffmpeg","-hide_banner","-nostdin","-f","f32le","-ar",str(SR),"-ac","2","-i","-"]
        info = subprocess.run(ff+["-af","ebur128=framelog=quiet","-f","null","-"],
                              input=raw,stderr=subprocess.PIPE,check=True)
        lufs = float(re.findall(rb"I:\s+([-0-9.]+) LUFS",info.stderr)[-1])
        gain = -15.2 - lufs
        DIRECTORIO.mkdir(exist_ok=True)
        subprocess.run(ff+["-v","error","-af",f"volume={gain}dB,alimiter=limit=0.82:level=0:latency=1",
                          "-c:a","libopus","-b:a","144k","-application","audio",
                          "-metadata","title="+titulo,"-metadata","artist="+artista,
                          "-metadata","album=Surco • Sesiones","-metadata",f"track={numero}",
                          "-y",str(DIRECTORIO/f"demo{numero}.opus")],input=raw,check=True)
        print(f"{titulo} ({len(x)/SR:.2f} s)  {lufs} LUFS antes de ajustar {gain:+.1f} dB", flush=True)
        muestra.cache_clear()


def marea():
    s = Sesion(88,28,71,.056,.16)
    cambios = [
        ("D2","A2","A3 C#4 E4 F#4"),
        ("F#2","C#3","A3 C#4 E4 G#4"),
        ("E2","B2","G#3 B3 C#4 F#4"),
        ("A1","E2","G#3 B3 C#4 E4"),
        ("B1","F#2","A3 C#4 D4 F#4"),
        ("C#2","G#2","G#3 B3 C#4 E4"),
        ("D2","A2","F#3 A3 C#4 E4"),
        ("E2","B2","G#3 B3 D4 F#4")
    ]
    motivos = [
        [(0,"F#5",.64),(.75,"E5",.5),(1.5,"C#5",.9),(3,"B4",.4),(3.5,"A4",1.3),
         (5.5,"C#5",.44),(6.25,"E5",.55),(7,"G#5",.6)],
        [(.5,"F#5",1),(2,"E5",.5),(2.75,"C#5",.58),(3.5,"B4",1.6),(5.5,"G#4",.46),(6,"A4",1)],
        [(0,"C#5",.35),(.5,"D5",.55),(1.5,"F#5",1.4),(3.5,"A5",.5),(4.5,"G#5",.8),
         (6,"E5",1.2),(7.5,"C#5",.33)],
        [(0,"A4",1),(1.5,"B4",.7),(2.5,"C#5",1),(4,"B4",.5),(4.75,"A4",.6),
         (5.5,"G#4",.7),(6.5,"E4",1)]
    ]
    for i in range(28):
        b = i*4
        raiz,quinta,notas = cambios[i%8 if i < 24 else i-24]
        acorde = notas.split()
        s.acorde("teclas",b,acorde,1.97,.134)
        s.acorde("teclas",b+2.52,acorde[1:],1.03,.098,-.19)
        s.nota("teclas",b,tono(raiz)+12,2.4,.13,-.18,.24)
        if i>=2:
            s.acorde("cuerdas",b,acorde,3.91,.083 if i<24 else .057,0,.74)
        if i%2==0 and (i<12 or i>=16):
            s.frase("vidrio",b,motivos[(i//2)%4],.182 if i<24 else .137,.31)
        if i in (3,15,23):
            s.nota("aire",b+1,0,3.46,.033,-.3,.43)
        if 4<=i<24:
            for pos,n,d in [(0,raiz,1.32),(1.75,quinta,.4),(2.5,raiz,.91),(3.53,quinta,.38)]:
                s.nota("bajo",b+pos,n,d,.328,0,0)
            for pos in ([0,1.75,2.5] if i%2==0 else [0,2,2.75,3.52]):
                s.golpe("bombo",b+pos,.64)
            for pos in [1.018,3.018]:
                s.golpe("aro" if i<8 else "caja",b+pos,.236)
            for k in range(8):
                s.golpe("arena" if k%2 else "charles",b+.5*k,.083 if k%2 else .041,.35)
            if i%4==3:
                s.golpe("caja",b+3.75,.095,-.32)
        if 10<=i<24:
            for k,idx in enumerate([1,3,2,0,1]):
                s.nota("nylon",b+[.5,1.25,2,2.75,3.5][k],tono(acorde[idx])+12,.49,
                       .065 if i<12 or i>=16 else .144,-.43,.32,.23)
    s.guardar(1,"Marea baja","Isla Norte")


def orbita():
    s = Sesion(115,36,115,.008,.47)
    cambios = [
        ("G1","D2","Bb3 D4 F4 A4"),("Bb1","F2","Bb3 D4 F4 A4"),
        ("F1","C2","A3 C4 F4 G4"),("C2","G2","G3 C4 E4 G4"),
        ("Eb2","Bb2","G3 Bb3 D4 F4"),("G1","D2","G3 Bb3 D4 F4"),
        ("F1","C2","A3 C4 F4 G4"),("D2","A2","A3 C4 D4 F#4")]
    tema = [
        [(.5,"D5",.41),(1,"F5",.34),(1.5,"G5",1.14),(3,"A5",.38),(3.5,"F5",1.4),
         (5.5,"D5",.38),(6,"C5",.83),(7.5,"A4",.41)],
        [(0,"C5",.68),(1,"A4",.29),(1.5,"G4",.82),(2.5,"F4",1.36),
         (4.5,"G4",.63),(5.5,"C5",.33),(6,"E5",1.2)],
        [(0,"D5",1.37),(1.5,"Bb4",.54),(2.5,"G4",.86),(3.5,"Bb4",.68),(4.5,"D5",.32),
         (5,"F5",.94),(6.5,"G5",1.28)],
        [(.5,"A5",.47),(1,"G5",.41),(1.5,"F5",1.35),(3,"C5",.44),
         (4,"D5",.43),(4.5,"C5",.39),(5,"A4",.47),(6,"F#4",1.31)]
    ]
    for i in range(36):
        b = 4*i
        j = (i-4)%8 if i>=4 else i
        raiz,quinta,notas = cambios[j]
        acorde = notas.split()
        s.acorde("cuerdas",b,acorde,3.88,.106,0,.82)
        if i<20 or i>=24:
            for k,m in enumerate([0,1,2,3,1,2,3,2,0,2,3,1,0,1,2,1]):
                up = 12 if k%4==3 or (i%4==3 and k>=12) else 0
                s.nota("pulso",b+.25*k,tono(acorde[m])+up,.225,
                       .117 if i<4 or i>=32 else .089,.42*sin(.93*k),.16,.253)
        if 4<=i<32:
            for p,n,d in [(0,raiz,.39),(.5,raiz,.37),(.98,quinta,.28),(1.5,tono(raiz)+12,.38),
                          (2,raiz,.34),(2.5,raiz,.19),(2.75,quinta,.18),(3.5,tono(raiz)+12,.36)]:
                s.nota("moog",b+p,n,d,.31,0,.015)
            if i not in (20,21,22):
                for k in range(4):
                    if i%8==3 and k==3:
                        continue
                    s.golpe("bombo",b+k,.76)
                    s.golpe("abierto",b+k+.5,.072,.35)
                    s.golpe("charles",b+k+.25,.045,-.29)
                    if k%2:
                        s.golpe("caja",b+k,.246,-.11)
                    if i>=12:
                        s.golpe("charles",b+k+.75,.038,-.36)
            if i%8==3:
                for k in range(4):
                    s.golpe("caja",b+3+.25*k,.087+.042*k,-.5+k*.28)
        if i in [3,11,19,23,31]:
            s.nota("aire",b+1,0,4.34,.045,0,.34)
        if i%2==0 and (8<=i<20 or 24<=i<32):
            s.frase("solista",b,tema[j//2],.16,.29,-.09)
        if i in [20,22,32,34]:
            s.frase("vidrio",b,[(p,tono(n)-12,d) for p,n,d in tema[j//2]],.15,.35,-.15)
    s.guardar(2,"Órbita","Vega Solar")


def luz():
    s = Sesion(84,28,42,.028,.08)
    cambios = [
        ("G2","D3","B3 D4 E4 A4"),("F#2","B2","A3 B3 D4 F#4"),
        ("E2","B2","G3 B3 D4 F#4"),("A2","E3","G3 B3 C#4 E4"),
        ("A2","E3","G3 B3 C4 E4"),("D2","A2","F#3 A3 C4 E4"),
        ("G2","D3","F#3 A3 B3 D4"),("B1","F#2","A3 B3 D#4 F#4")]
    frases = [
        [(.5,"B4",.28),(1,"D5",.3),(1.5,"E5",.88),(2.75,"D5",.35),(3.5,"A4",1.09),
         (5,"B4",.31),(5.5,"A4",.42),(6,"F#4",.74),(7.5,"D4",.32)],
        [(0,"E4",.78),(1.5,"G4",.37),(2,"B4",.5),(3,"D5",.43),(3.5,"E5",1),
         (5.5,"C#5",.35),(6.25,"B4",.32),(6.74,"A4",.8)],
        [(.5,"A4",.4),(1.5,"C5",.32),(2,"E5",.53),(3.25,"G5",.39),(3.75,"F#5",.61),
         (5,"E5",.42),(5.5,"C5",.35),(6,"A4",.56),(7.5,"F#4",.25)],
        [(0,"G4",.72),(1.5,"A4",.34),(2.25,"B4",.53),(3,"D5",.42),(4.5,"B4",.42),
         (5.5,"A4",.52),(6,"F#4",.48),(6.75,"D#4",.77)]
    ]
    for i in range(28):
        b = i*4
        j = i%8 if i<24 else [4,5,6,6][i-24]
        raiz,quinta,notas = cambios[j]
        acorde = notas.split()
        for p,d,v in ([(0,2.9,.16)] if i==27 else
                      [(0,.45,.129),(.79,.37,.10),(1.56,.69,.115),(2.53,.43,.091),(3.44,.44,.102)]):
            s.acorde("nylon",b+p,acorde,d,v,-.25,.32)
        if i==27:
            s.nota("bajo",b,raiz,2.7,.24,0,.03)
            s.nota("marimba",b,"G5",2.3,.15,.18,.36,.21)
            break
        if i%2==0 and i<26 and not 8<=i<12:
            s.frase("marimba",b,frases[j//2],.202,.18,.23)
        if i>=4:
            for p,n,d in [(0,raiz,1.28),(1.56,quinta,.34),(2,quinta,1.07),(3.49,raiz,.37)]:
                s.nota("bajo",b,n,d,.27,0,.017)
            for p in [0,1.57,2,3.55]:
                s.golpe("bombo",b+p,.41 if p==int(p) else .263)
            for p in ([1,2.5] if i%2 else [.75,2,3.5]):
                s.golpe("aro",b+p,.157,.24)
            if 8<=i<24:
                for pos,n in [(.5,"C4"),(1.74,"G3"),(2.75,"C4"),(3,"G3")]:
                    s.nota("conga",b+pos,n,.46,.113,-.42,.29)
        if i>=2:
            for k in range(16):
                s.golpe("arena",b+.25*k,[.079,.039,.063,.04][k%4],.44)
        if 8<=i<26:
            s.acorde("teclas",b,acorde,2.18,.071,.47,.36)
            for k,idx in enumerate([2,3,1,0,2,1]):
                s.nota("teclas",b+[.5,1,1.77,2.5,3,3.52][k],tono(acorde[idx])+12,.31,
                       .112 if i<12 else .049,.42,.29,.24)
    s.guardar(3,"Luz de paso","Costa Azul")


if __name__ == "__main__":
    for i, pieza in enumerate([marea,orbita,luz],1):
        if len(sys.argv)==1 or str(i) in sys.argv:
            pieza()
