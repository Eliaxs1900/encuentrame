#!/usr/bin/env python3
"""
Hace test/fixtures/ine-callejero.zip: un trozo del Callejero del Censo Electoral del INE (CC BY 4.0), tal cual viene,
con solo las vías y municipios que usan las pruebas. Son calles conocidas de Madrid y de Barcelona, y alguna de su
provincia, elegidas por lo que prueban.

Uso: python3 -I herramientas/hacer-fixture.py caj_esp_072026.zip test/fixtures/ine-callejero.zip
"""
import sys
import zipfile

# Municipios (provincia + municipio): la línea del municipio (unidad 0000000) y, si se dice, unidades poblacionales.
MUNICIPIOS = {
    '28079': [],  # Madrid
    '08019': [],  # Barcelona
    '28115': ['0022800', '0022899'],  # Pozuelo de Alarcón, con su núcleo Retamares (que no es municipio)
    '28005': [],  # Alcalá de Henares
    '23002': [],  # Alcalá la Real: sin calles, para «alcala» a secas
    '02007': [],  # Alcalá del Júcar: ídem
}

# Vías (provincia + municipio + vía) y por qué están.
VIAS = {
    '2807903981': 'CALLE MAYOR de Madrid: con la PLAZA MAYOR, «Mayor 3, Madrid» es a elegir',
    '2807903982': 'PLAZA MAYOR de Madrid',
    '2807900539': 'CALLE ARENAL de Madrid: un solo CP (28013); con «madrid» a secas, la capital primero',
    '2811500057': 'CALLE ARENAL de Pozuelo de Alarcón: la misma calle en otro municipio de la provincia',
    '2800500258': 'CALLE MAYOR de Alcalá de Henares: municipio de varias palabras y «alcala» a secas',
    '2800500105': 'CALLE COLEGIOS de Alcalá de Henares: no está en la capital; con «madrid» se sugiere en la provincia',
    '0801901681': 'PASSEIG GRACIA de Barcelona: dos CP (08007 y 08008); sin número, a elegir',
    '0801901783': "CARRER HOSPITAL (DE L') de Barcelona: partículas en catalán",
    '0801902124': 'AVINGUDA MADRID de Barcelona: una calle que se llama como un municipio',
}


def main(source: str, target: str) -> None:
    with zipfile.ZipFile(source) as z, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as out:
        # En el orden de siempre (UP, VIAS, TRAM), sea cual sea el del zip del INE.
        kinds = {name.rsplit('/', 1)[-1].split('.', 1)[0]: name for name in z.namelist()}
        for kind in ('UP', 'VIAS', 'TRAM'):
            name = kinds[kind]
            keep = []
            for line in z.read(name).decode('latin1').splitlines():
                if kind == 'UP':
                    unit = line[5:12]
                    if line[:5] in MUNICIPIOS and (unit == '0000000' or unit in MUNICIPIOS[line[:5]]):
                        keep.append(line)
                elif kind == 'VIAS':
                    if line[:10] in VIAS:
                        keep.append(line)
                elif line[:5] + line[20:25] in VIAS:
                    keep.append(line)
            out.writestr(name, ('\r\n'.join(keep) + '\r\n').encode('latin1'))
            print(f'{name}: {len(keep)} líneas')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
