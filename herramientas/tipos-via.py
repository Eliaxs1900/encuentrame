#!/usr/bin/env python3
"""
Genera src/tipos-via.ts (el diccionario de tipos de vía) a partir de TiposVia.csv del INE
(https://www.ine.es/dyngs/DAB/es/index.htm?cid=1390, «Relación de tipos de vía»; CC BY 4.0).

El CSV trae `TIPO_VIA;SINONIMO;DESCRIPCION;COMENTARIO`: cada código con sus sinónimos en las otras lenguas
(«C/» ↔ «CALLE» ↔ «CARRER» ↔ «KALE» ↔ «RUA»). Los sinónimos encadenados forman una clase. Lo que el INE trae mal
separado o mal enlazado se corrige aquí, a mano:
- «PUJADA,SUBIDA»: dos tipos en una descripción → se parten.
- «CIRCUMVAL.LACIO»: la ele geminada catalana (l·l) escrita con punto → «circumvallacio».
- «PORLONGACION»: errata de «PROLONGACION» → las dos formas, en la misma clase.
- «PSAXE» tiene dos descripciones («PASAXE», pasaje, y «PARAXE», paraje) y une PASAJE con PARAJE → se separan.
- «ALD» (ALDEA) aparece como sinónimo de «GUNEA»/«ZONA» → aldea va aparte.
- «.» («CARACTER», a extinguir) no es un tipo.

Uso: python3 -I herramientas/tipos-via.py TiposVia.csv > src/tipos-via.ts
"""
import collections
import sys
import unicodedata

# Primero, el nombre en castellano: es el que da nombre a la clase.
SPANISH_FIRST = [
    'calle', 'avenida', 'plaza', 'paseo', 'camino', 'carretera', 'travesia', 'pasaje', 'paraje', 'urbanizacion',
    'barrio', 'barriada', 'ronda', 'glorieta', 'callejon', 'calleja', 'lugar', 'poligono', 'cuesta', 'subida', 'bajada',
    'parque', 'jardin', 'rambla', 'muelle', 'playa', 'arrabal', 'atajo', 'acceso', 'arroyo', 'sendero', 'senda',
    'grupo', 'zona', 'aldea', 'via', 'rinconada', 'alameda', 'alto', 'apartamentos', 'arboleda', 'autovia', 'bulevar',
    'canton', 'cerro', 'conjunto', 'prolongacion', 'puente', 'torrente', 'ribera', 'sector', 'monte', 'costa',
    'carril', 'carrera', 'escalera', 'mirador', 'molino', 'portal', 'colonia', 'caserio', 'circunvalacion',
]
# Clases que el CSV junta y no son lo mismo (ver arriba): forma → clase propia.
SPLIT = {
    'paraje': 'paraje', 'paratge': 'paraje', 'paraxe': 'paraje', 'praje': 'paraje', 'prage': 'paraje',
    'aldea': 'aldea', 'ald': 'aldea',
}


def form(text):
    """Como se compara: minúsculas, sin tildes, ñ → n, ç → c, l·l → ll, sin punto ni barra al final."""
    text = unicodedata.normalize('NFD', text.strip().lower())
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    text = text.replace('ñ', 'n').replace('ç', 'c').replace('l.l', 'll').replace('l·l', 'll')
    return ' '.join(text.rstrip('./\\').split())


def main(path):
    rows = [line.split(';') for line in open(path, encoding='latin1').read().splitlines()[1:] if line.strip()]
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        parent[find(a)] = find(b)

    names = collections.defaultdict(set)
    for row in rows:
        code, synonym, description = (cell.strip() for cell in row[:3])
        if code == '.' or not code:
            continue
        for piece in description.split(','):
            names[form(code)].add(form(piece))
        if form(description) == 'porlongacion':
            names[form(code)].add('prolongacion')
        if synonym and synonym != '.' and form(synonym) not in SPLIT and form(code) not in SPLIT:
            union(form(code), form(synonym))
        else:
            find(form(code))
    classes = collections.defaultdict(set)
    for code in list(parent):
        root = find(code)
        classes[root].add(code)
        classes[root] |= {name for name in names[code] if name not in SPLIT}
    split = collections.defaultdict(set)
    for code, names_of in names.items():
        for name in names_of:
            if name in SPLIT:
                split[SPLIT[name]].add(name)
                # El código, solo si todas sus descripciones van a la misma clase partida (PSAXE es PASAXE y PARAXE: se
                # queda en pasaje, que es lo que dice el callejero).
                if all(SPLIT.get(n) == SPLIT[name] for n in names_of):
                    split[SPLIT[name]].add(code)
    groups = [sorted(group) for group in classes.values() if group] + [sorted(group) for group in split.values()]
    # Las formas de una clase partida no se quedan también en la otra.
    taken = {f for group in split.values() for f in group}
    groups = [[f for f in g if f not in taken] if not set(g) <= taken else g for g in groups]
    groups = [g for g in groups if g]

    def label(group):
        for name in SPANISH_FIRST:
            if name in group:
                return name
        longest = sorted(group, key=lambda f: (-len(f), f))
        return longest[0]

    # Los «CMNO …» del INE, también escritos enteros («Camino Viejo de …»).
    for group in groups:
        for short, full in (('cmno viejo', 'camino viejo'), ('cmno nuevo', 'camino nuevo'), ('cmno hondo', 'camino hondo')):
            if short in group:
                group.append(full)
    # Dos clases con una forma en común son la misma («PUJADA» sola, código PDA, y «PUJADA,SUBIDA», código PJDA).
    merged = []
    for group in groups:
        group = set(group)
        for other in [m for m in merged if m & group]:
            merged.remove(other)
            group |= other
        merged.append(group)
    groups = [sorted(g) for g in merged]
    by_label = {}
    for group in groups:
        key = label(group)
        by_label.setdefault(key, set()).update(group)
    print('/**')
    print(' * Tipos de vía del INE (TiposVia.csv, https://www.ine.es/dyngs/DAB/es/index.htm?cid=1390, CC BY 4.0), agrupados')
    print(' * por sinónimos: cada clase con sus códigos y nombres en castellano, catalán, gallego, euskera y asturiano,')
    print(' * en minúsculas y sin tildes. GENERADO por herramientas/tipos-via.py: no se edita a mano.')
    print(' */')
    print('export const CLASES_TIPO_VIA: Readonly<Record<string, readonly string[]>> = {')
    for key in sorted(by_label):
        forms = sorted(by_label[key] - {key})
        quoted = ', '.join(f"'{f}'" for f in [key, *forms])
        print(f"  '{key}': [{quoted}],")
    print('};')


if __name__ == '__main__':
    main(sys.argv[1])
