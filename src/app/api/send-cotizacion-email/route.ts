import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { localeDeMoneda } from '@/shared/lib/format-number'

// MONTOS: sin decimales y con el formato de miles de SU moneda (tipo_moneda).
function fmtMoney(n: number, tipoMoneda?: string) {
  return Math.round(Number(n) || 0).toLocaleString(tipoMoneda ? localeDeMoneda(tipoMoneda) : 'en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
}
// CANTIDADES: conservan sus 2 decimales.
function fmtCant(n: number) {
  return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export async function POST(req: Request) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let to = '', asunto = '', mensaje = '', cotizacion: any = {}
  try {
    const body = await req.json()
    to = body.to; asunto = body.asunto; mensaje = body.mensaje; cotizacion = body.cotizacion

    if (!to || !cotizacion?.codigo) {
      return NextResponse.json({ error: 'Faltan campos requeridos' }, { status: 400 })
    }

    const esConstruccion = (cotizacion.categoria || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes('construc')
    const subtotal = cotizacion.detalles.reduce((s: number, d: { subtotal: number }) => s + d.subtotal, 0)
    const admin = esConstruccion ? subtotal * ((cotizacion.aiu_admin_pct || 0) / 100) : 0
    const imprev = esConstruccion ? subtotal * ((cotizacion.aiu_imprev_pct || 0) / 100) : 0
    const utilidad = esConstruccion ? subtotal * ((cotizacion.aiu_utilidad_pct || 0) / 100) : 0
    const impuesto = esConstruccion ? utilidad * (cotizacion.pct_impuesto / 100) : subtotal * (cotizacion.pct_impuesto / 100)
    const total = esConstruccion ? subtotal + admin + imprev + utilidad + impuesto : subtotal + impuesto

    // Generate PDF
    const doc = new jsPDF()
    doc.setFillColor(30, 27, 75)
    doc.rect(0, 0, 210, 32, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(18)
    doc.text('COTIZACIÓN', 14, 16)
    doc.setFontSize(12)
    doc.text(cotizacion.codigo, 14, 26)
    doc.setFontSize(10)
    doc.text(`Fecha: ${cotizacion.fecha_emision}`, 150, 16)
    doc.text(`Vence: ${cotizacion.fecha_vencimiento}`, 150, 22)

    doc.setTextColor(0, 0, 0)
    doc.setFontSize(10)
    let y = 40
    doc.text(`Empresa: ${cotizacion.cliente_nombre}`, 14, y)
    doc.text(`Contacto: ${cotizacion.contacto_nombre || '—'}`, 14, y + 6)
    doc.text(`Condición de Pago: ${cotizacion.condicion_pago}`, 14, y + 12)
    doc.text(`Moneda: ${cotizacion.tipo_moneda || 'Pesos Colombianos'}`, 14, y + 18)
    doc.text(`Vendedor: ${cotizacion.vendedor || cotizacion.responsable}`, 120, y)

    autoTable(doc, {
      startY: y + 22,
      head: [['Código', 'Descripción', 'Cant.', 'Unidad', 'Precio Unit.', 'Desc.%', 'Subtotal']],
      body: cotizacion.detalles.map((d: { codigo_producto: string; descripcion: string; cantidad: number; unidad_medida: string; precio_unitario: number; descuento_pct: number; subtotal: number }) => [
        d.codigo_producto, d.descripcion, fmtCant(d.cantidad), d.unidad_medida,
        `${fmtMoney(d.precio_unitario, cotizacion.tipo_moneda)}`, `${d.descuento_pct}%`, `${fmtMoney(d.subtotal, cotizacion.tipo_moneda)}`
      ]),
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [30, 27, 75], textColor: 255 },
      alternateRowStyles: { fillColor: [245, 247, 250] },
    })

    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY || 150
    doc.setFontSize(10)
    let ty = finalY + 10
    doc.text(`Subtotal: ${fmtMoney(subtotal, cotizacion.tipo_moneda)}`, 140, ty)
    if (esConstruccion) {
      ty += 6; doc.text(`Administracion (${cotizacion.aiu_admin_pct || 0}%): ${fmtMoney(admin, cotizacion.tipo_moneda)}`, 140, ty)
      ty += 6; doc.text(`Imprevistos (${cotizacion.aiu_imprev_pct || 0}%): ${fmtMoney(imprev, cotizacion.tipo_moneda)}`, 140, ty)
      ty += 6; doc.text(`Utilidad (${cotizacion.aiu_utilidad_pct || 0}%): ${fmtMoney(utilidad, cotizacion.tipo_moneda)}`, 140, ty)
      ty += 6; doc.text(`IVA ${cotizacion.pct_impuesto}% sobre Utilidad: ${fmtMoney(impuesto, cotizacion.tipo_moneda)}`, 140, ty)
    } else {
      ty += 6; doc.text(`IVA ${cotizacion.pct_impuesto}%: ${fmtMoney(impuesto, cotizacion.tipo_moneda)}`, 140, ty)
    }
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    ty += 8; doc.text(`TOTAL: ${fmtMoney(total, cotizacion.tipo_moneda)}`, 140, ty)

    if (cotizacion.observaciones) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.text(`Observaciones: ${cotizacion.observaciones}`, 14, finalY + 10)
    }

    const pdfBuffer = Buffer.from(doc.output('arraybuffer'))

    // Email HTML
    const html = `
      <div style="font-family:Arial;max-width:600px;margin:0 auto">
        <div style="background:#1e1b4b;padding:20px;border-radius:10px 10px 0 0">
          <h2 style="color:#fff;margin:0">Cotización ${cotizacion.codigo}</h2>
        </div>
        <div style="padding:20px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 10px 10px">
          ${mensaje ? `<p style="margin-bottom:16px">${mensaje}</p>` : ''}
          <table style="width:100%;margin-bottom:16px">
            <tr><td style="color:#6b7280;padding:4px 0">Empresa:</td><td style="font-weight:600">${cotizacion.cliente_nombre}</td></tr>
            <tr><td style="color:#6b7280;padding:4px 0">Fecha:</td><td>${cotizacion.fecha_emision}</td></tr>
            <tr><td style="color:#6b7280;padding:4px 0">Vencimiento:</td><td>${cotizacion.fecha_vencimiento}</td></tr>
            <tr><td style="color:#6b7280;padding:4px 0">Condición:</td><td>${cotizacion.condicion_pago}</td></tr>
          </table>
          <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
            <thead><tr style="background:#f3f4f6">
              <th style="padding:8px;text-align:left;font-size:12px;border-bottom:2px solid #e5e7eb">Producto</th>
              <th style="padding:8px;text-align:center;font-size:12px;border-bottom:2px solid #e5e7eb">Cant.</th>
              <th style="padding:8px;text-align:right;font-size:12px;border-bottom:2px solid #e5e7eb">Subtotal</th>
            </tr></thead>
            <tbody>
              ${cotizacion.detalles.map((d: { descripcion: string; cantidad: number; subtotal: number }, i: number) => `
                <tr style="background:${i % 2 === 0 ? '#fff' : '#f9fafb'}">
                  <td style="padding:6px 8px;font-size:12px;border-bottom:1px solid #e5e7eb">${d.descripcion}</td>
                  <td style="padding:6px 8px;font-size:12px;text-align:center;border-bottom:1px solid #e5e7eb">${fmtCant(d.cantidad)}</td>
                  <td style="padding:6px 8px;font-size:12px;text-align:right;border-bottom:1px solid #e5e7eb">${fmtMoney(d.subtotal, cotizacion.tipo_moneda)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div style="text-align:right;font-size:14px">
            <p>Subtotal: <strong>${fmtMoney(subtotal, cotizacion.tipo_moneda)}</strong></p>
            ${esConstruccion ? `
            <p>Administración (${cotizacion.aiu_admin_pct || 0}%): <strong>${fmtMoney(admin, cotizacion.tipo_moneda)}</strong></p>
            <p>Imprevistos (${cotizacion.aiu_imprev_pct || 0}%): <strong>${fmtMoney(imprev, cotizacion.tipo_moneda)}</strong></p>
            <p>Utilidad (${cotizacion.aiu_utilidad_pct || 0}%): <strong>${fmtMoney(utilidad, cotizacion.tipo_moneda)}</strong></p>
            <p>IVA ${cotizacion.pct_impuesto}% sobre Utilidad: <strong>${fmtMoney(impuesto, cotizacion.tipo_moneda)}</strong></p>` : `
            <p>IVA ${cotizacion.pct_impuesto}%: <strong>${fmtMoney(impuesto, cotizacion.tipo_moneda)}</strong></p>`}
            <p style="font-size:18px;color:#1e1b4b">Total: <strong>${fmtMoney(total, cotizacion.tipo_moneda)}</strong></p>
          </div>
        </div>
        <p style="text-align:center;color:#9ca3af;font-size:11px;margin-top:16px">CRM Comercial</p>
      </div>`

    // Send email
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '465'),
      secure: true,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })

    await transporter.sendMail({
      from: `"NORTON" <${process.env.SMTP_USER}>`,
      to,
      subject: asunto || `Cotización ${cotizacion.codigo}`,
      html,
      attachments: [{ filename: `${cotizacion.codigo}.pdf`, content: pdfBuffer }],
    })

    // Registrar correo en log
    try {
      const logUrl = new URL('/api/correos-log', req.url)
      await fetch(logUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          de: process.env.SMTP_USER,
          para: to,
          asunto: asunto || `Cotización ${cotizacion.codigo}`,
          modulo: 'cotizaciones',
          referencia: cotizacion.codigo,
          estado: 'Enviado',
        }),
      })
    } catch { /* no bloquear si falla el log */ }

    return NextResponse.json({ success: true, message: 'Cotización enviada correctamente' })
  } catch (error) {
    console.error('Error sending cotizacion email:', error)

    // Registrar error en log
    try {
      const logUrl = new URL('/api/correos-log', req.url)
      await fetch(logUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          de: process.env.SMTP_USER,
          para: to,
          asunto: asunto || 'Cotización',
          modulo: 'cotizaciones',
          referencia: cotizacion?.codigo || '',
          estado: 'Error',
          detalle_error: String(error),
        }),
      })
    } catch { /* ignore */ }

    return NextResponse.json({ error: 'Error al enviar el correo' }, { status: 500 })
  }
}
