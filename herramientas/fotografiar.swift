// Fotografía cada momento de una escena de los GIFs (demo/fotograma.html) con WebKit, sin abrir ninguna ventana.
//
//     swift herramientas/fotografiar.swift demo/fotograma.html <momentos.json> <carpeta de salida>
//
// Carga la página una vez y, por cada momento, llama a `pintar(momento)` y guarda `NNNN.png` (al doble en Retina).
import AppKit
import WebKit

let argumentos = CommandLine.arguments
guard argumentos.count == 4 else {
  FileHandle.standardError.write("uso: fotografiar.swift <demo.html> <momentos.json> <carpeta>\n".data(using: .utf8)!)
  exit(2)
}
let pagina = URL(fileURLWithPath: argumentos[1])
let momentos = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: argumentos[2]))) as! [Any]
let carpeta = URL(fileURLWithPath: argumentos[3])
try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)

let ancho: CGFloat = 760

final class Cargador: NSObject, WKNavigationDelegate {
  var cargada: CheckedContinuation<Void, Never>?
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { cargada?.resume(); cargada = nil }
}

@MainActor
func fotografiar() async {
  let aplicacion = NSApplication.shared
  aplicacion.setActivationPolicy(.prohibited)
  let vista = WKWebView(frame: NSRect(x: 0, y: 0, width: ancho, height: 600))
  // Una ventana fuera de la pantalla y sin enseñar: WebKit necesita una para pintar.
  let ventana = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: ancho, height: 600),
                         styleMask: [.borderless], backing: .buffered, defer: false)
  ventana.contentView = vista
  let cargador = Cargador()
  vista.navigationDelegate = cargador
  await withCheckedContinuation { continuacion in
    cargador.cargada = continuacion
    vista.loadFileURL(pagina, allowingReadAccessTo: pagina.deletingLastPathComponent())
  }
  for (i, momento) in momentos.enumerated() {
    let json = String(data: try! JSONSerialization.data(withJSONObject: momento), encoding: .utf8)!
    let alto = (try? await vista.evaluateJavaScript("pintar(\(json))")) as? Double ?? 600
    let tamano = NSRect(x: 0, y: 0, width: ancho, height: CGFloat(alto))
    ventana.setContentSize(tamano.size)
    vista.frame = tamano
    let ajustes = WKSnapshotConfiguration()
    ajustes.rect = tamano
    ajustes.snapshotWidth = NSNumber(value: Double(ancho)) // con la pantalla Retina, sale al doble
    let imagen = try! await vista.takeSnapshot(configuration: ajustes)
    let mapa = NSBitmapImageRep(data: imagen.tiffRepresentation!)!
    let png = mapa.representation(using: .png, properties: [:])!
    try! png.write(to: carpeta.appendingPathComponent(String(format: "%04d.png", i)))
  }
  print("\(momentos.count) fotos en \(carpeta.path)")
}

Task { @MainActor in
  await fotografiar()
  exit(0)
}
RunLoop.main.run()
