import{t as e}from"./paperclip-COSyfIqg.js";import{t}from"./printer-Cr571XSV.js";import{t as n}from"./triangle-alert-C53ykyq-.js";import{B as r,Dt as i,Ot as a,P as o,dt as s,ht as c,i as l,o as u,r as d}from"./index-aBtReP-a.js";import{r as f}from"./formatters-1Wac0K0g.js";import{i as p,t as m}from"./downloadReceipt-zXGFCWzB.js";var h=a(i(),1),g=`/assets/sarfrazsign-BPg-xfJM.png`,_=`/assets/khurshidsign-DXY5baM0.png`,v=u();function y({transactionId:i,voucherId:a,initialData:u,onClose:y}){let[b,x]=(0,h.useState)(u||null),[S,C]=(0,h.useState)(!u),[w,T]=(0,h.useState)(!1),[E,D]=(0,h.useState)(!1),[O,k]=(0,h.useState)(``),A=i||a||u?._id;(0,h.useEffect)(()=>{A&&!u?.property&&(async()=>{if(!A&&!u){k(`No valid transaction ID provided for printing.`),C(!1);return}try{C(!0),k(``);let e=await o.getPrintDetail(A),t=e.data||e;x(t)}catch(e){console.error(`Failed to load voucher print detail:`,e),k(e.response?.data?.message||e.message||`Failed to fetch voucher print details.`)}finally{C(!1)}})()},[A]);let j=async()=>{try{D(!0),await o.printSingleVoucherPDF(A)}catch(e){console.error(`Print PDF error:`,e),window.print()}finally{D(!1)}},M=async()=>{try{T(!0),await o.downloadSingleVoucherPDF(A,b?.voucherNo)}catch(e){console.error(`Download PDF error:`,e),alert(`Failed to download PDF. Please try again.`)}finally{T(!1)}};if(S)return(0,v.jsx)(`div`,{className:`fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4`,children:(0,v.jsx)(`div`,{className:`bg-white rounded-2xl p-6 text-center shadow-xl border border-slate-200`,children:(0,v.jsx)(d,{variant:`section`,className:`py-2`})})});if(O||!b)return(0,v.jsx)(`div`,{className:`fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4`,children:(0,v.jsxs)(`div`,{className:`bg-white rounded-2xl p-6 max-w-sm w-full space-y-4 text-center shadow-xl border border-slate-200`,children:[(0,v.jsx)(n,{size:32,className:`text-rose-600 mx-auto`}),(0,v.jsx)(`div`,{className:`text-xs font-bold text-slate-900`,children:O||`Record not found.`}),(0,v.jsx)(`button`,{onClick:y,className:`px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold w-full`,children:`Close`})]})});let N=b.status===`PENDING`||b.status===`PENDING_VERIFICATION`,P=b.documentTitle?.includes(`RENT`)||b.reportCategory===`Rent`;return(0,v.jsxs)(`div`,{className:`fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-md overflow-y-auto flex justify-center p-2 sm:p-4 md:p-6 font-sans`,children:[(0,v.jsxs)(`div`,{className:`relative bg-slate-200 rounded-2xl shadow-2xl max-w-4xl w-full flex flex-col my-auto border border-slate-300 overflow-hidden`,children:[(0,v.jsxs)(`div`,{className:`bg-slate-900 text-white px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5 no-print border-b border-slate-800`,children:[(0,v.jsxs)(`div`,{className:`flex items-center gap-2`,children:[(0,v.jsx)(t,{size:18,className:`text-blue-400`}),(0,v.jsxs)(`span`,{className:`text-xs font-black uppercase tracking-wider`,children:[`A4 Voucher (`,b.voucherNo,`)`]})]}),(0,v.jsxs)(`div`,{className:`flex flex-wrap items-center gap-2`,children:[(0,v.jsx)(`button`,{onClick:M,disabled:w||E,className:`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition`,title:`Download official A4 PDF`,children:w?(0,v.jsx)(d,{variant:`inline`,className:`text-white`}):(0,v.jsxs)(v.Fragment,{children:[(0,v.jsx)(s,{size:14}),(0,v.jsx)(`span`,{children:`PDF`})]})}),(0,v.jsx)(`button`,{onClick:j,disabled:w||E,className:`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition`,title:`Print exact PDF voucher`,children:E?(0,v.jsx)(d,{variant:`inline`,className:`text-white`}):(0,v.jsxs)(v.Fragment,{children:[(0,v.jsx)(t,{size:14}),(0,v.jsx)(`span`,{children:`Print`})]})}),b.attachments&&b.attachments.length>0&&(0,v.jsxs)(`button`,{onClick:()=>m(b.attachments,`Voucher_${b.voucherNo}_Receipt`),className:`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition`,title:`Download attached purchase / receipt images`,children:[(0,v.jsx)(s,{size:14}),(0,v.jsxs)(`span`,{children:[`Receipt (`,b.attachments.length,`)`]})]}),(0,v.jsx)(`button`,{onClick:y,className:`p-1.5 sm:p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition`,children:(0,v.jsx)(r,{size:18})})]})]}),(0,v.jsx)(`div`,{className:`p-4 sm:p-8 bg-slate-300 flex justify-center overflow-x-auto`,children:(0,v.jsxs)(`div`,{id:`printable-voucher-area`,className:`printable-a4-voucher bg-white text-slate-900 p-8 shadow-2xl rounded-none w-[210mm] min-h-[297mm] mx-auto flex flex-col justify-between border border-slate-300`,style:{width:`210mm`,minHeight:`290mm`,boxSizing:`border-box`},children:[(0,v.jsxs)(`div`,{className:`space-y-5`,children:[(0,v.jsxs)(`div`,{className:`flex items-center justify-between border-b-2 border-slate-900 pb-4`,children:[(0,v.jsxs)(`div`,{className:`flex items-center gap-4`,children:[(0,v.jsx)(`img`,{src:l,alt:`Pixx Technologies Logo`,className:`h-14 w-auto object-contain`}),(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`h1`,{className:`text-xl font-black tracking-tight text-slate-900 uppercase`,children:`PIXX TECHNOLOGIES`}),(0,v.jsx)(`p`,{className:`text-[11px] font-bold text-slate-600`,children:`Basement Office 4C, Chanbeli Block, Bahria Town Lahore`}),(0,v.jsxs)(`p`,{className:`text-[11px] font-bold text-slate-600`,children:[`Phone: `,(0,v.jsx)(`span`,{className:`font-mono`,children:`0345 9028996`}),` • Financial Management Systems`]})]})]}),(0,v.jsxs)(`div`,{className:`text-right`,children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-extrabold text-slate-500 tracking-wider`,children:`Official Company Voucher`}),(0,v.jsxs)(`div`,{className:`text-xs font-mono font-black text-blue-900 bg-blue-50 px-2.5 py-1 rounded border border-blue-200 mt-1 inline-block`,children:[`Voucher #: `,b.voucherNo]})]})]}),(0,v.jsxs)(`div`,{className:`flex items-center justify-between bg-slate-50 p-3 rounded-lg border border-slate-300`,children:[(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`h2`,{className:`text-sm font-black tracking-wide text-slate-900 uppercase`,children:b.documentTitle||(P?`RENT RECEIPT / VOUCHER`:`EXPENSE VOUCHER`)}),(0,v.jsxs)(`div`,{className:`text-[10px] font-semibold text-slate-500`,children:[`Transaction Date: `,(0,v.jsx)(`strong`,{className:`text-slate-900 font-mono`,children:b.date?new Date(b.date).toLocaleDateString(`en-GB`):`-`})]})]}),N?(0,v.jsxs)(`div`,{className:`flex items-center gap-1.5 bg-amber-100 border border-amber-300 text-amber-900 px-3 py-1 rounded text-xs font-black uppercase`,children:[(0,v.jsx)(n,{size:14,className:`text-amber-700`}),`PENDING VERIFICATION`]}):(0,v.jsxs)(`div`,{className:`flex items-center gap-1.5 bg-emerald-100 border border-emerald-300 text-emerald-900 px-3 py-1 rounded text-xs font-black uppercase`,children:[(0,v.jsx)(c,{size:14,className:`text-emerald-700`}),`POSTED & VERIFIED`]})]}),(0,v.jsxs)(`div`,{className:`grid grid-cols-2 gap-3 text-xs`,children:[(0,v.jsxs)(`div`,{className:`bg-slate-50 border border-slate-300 rounded-lg p-3 space-y-2`,children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 pb-1`,children:`Classification & Location`}),!P&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Expense Classification: `}),(0,v.jsx)(`span`,{className:`font-bold text-slate-900`,children:b.expenseClassification===`UNIT_EXPENSE`?`Unit Expense`:b.expenseClassification===`PROPERTY_OWN_EXPENSE`?`Property Own Expense`:`General Expense`})]}),b.property?.name&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Property / Plaza: `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.property.name}),b.property.code?(0,v.jsxs)(`span`,{className:`font-mono text-slate-600`,children:[` (`,b.property.code,`)`]}):``]}),b.unit?.name&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Unit / Shop: `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.unit.name})]}),b.tenant?.name&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Tenant Name: `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.tenant.name})]}),b.rentMonth&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Rent Billing Month: `}),(0,v.jsx)(`strong`,{className:`text-blue-900 font-mono`,children:b.rentMonth})]})]}),(0,v.jsxs)(`div`,{className:`bg-slate-50 border border-slate-300 rounded-lg p-3 space-y-2`,children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 pb-1`,children:`Accounting & Payment Accounts`}),(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Category Head: `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.category?.name||`General`})]}),(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Debit Account (Dr.): `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.drAccount?.name||`-`})]}),(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Credit Account (Cr.): `}),(0,v.jsx)(`strong`,{className:`text-slate-900`,children:b.crAccount?.name||`-`})]}),b.reference&&(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`span`,{className:`text-slate-500 font-semibold`,children:`Cheque / Reference: `}),(0,v.jsx)(`strong`,{className:`font-mono text-slate-900`,children:b.reference})]})]})]}),(0,v.jsxs)(`div`,{children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-bold text-slate-500 mb-1`,children:`Transaction Detail / Narration`}),(0,v.jsx)(`div`,{className:`p-3 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 leading-relaxed`,children:b.detail||`N/A`})]}),(0,v.jsx)(`div`,{className:`border border-slate-300 rounded-lg overflow-hidden`,children:(0,v.jsxs)(`table`,{className:`w-full text-xs text-left`,children:[(0,v.jsx)(`thead`,{className:`bg-slate-100 text-slate-800 uppercase font-bold border-b border-slate-300`,children:(0,v.jsxs)(`tr`,{children:[(0,v.jsx)(`th`,{className:`p-2.5`,children:`Account Head / Description`}),(0,v.jsx)(`th`,{className:`p-2.5`,children:`Category`}),(0,v.jsx)(`th`,{className:`p-2.5 text-right`,children:`Debit (Dr.)`}),(0,v.jsx)(`th`,{className:`p-2.5 text-right`,children:`Credit (Cr.)`})]})}),(0,v.jsxs)(`tbody`,{className:`divide-y divide-slate-200 font-semibold text-slate-900`,children:[(0,v.jsxs)(`tr`,{children:[(0,v.jsx)(`td`,{className:`p-2.5`,children:(()=>{let e=b.drAccount?.name||``,t=b.category?.name||``;return e&&t&&t.toLowerCase().startsWith(e.toLowerCase())?t:e&&t&&e!==t?`${e} — ${t}`:e||t||`Expense/Asset`})()}),(0,v.jsx)(`td`,{className:`p-2.5`,children:b.category?.name||`General`}),(0,v.jsx)(`td`,{className:`p-2.5 text-right font-mono font-bold`,children:f(b.amount)}),(0,v.jsx)(`td`,{className:`p-2.5 text-right font-mono text-slate-400`,children:`-`})]}),(0,v.jsxs)(`tr`,{children:[(0,v.jsx)(`td`,{className:`p-2.5`,children:b.crAccount?.name||`Payment Account`}),(0,v.jsx)(`td`,{className:`p-2.5`,children:b.category?.name||`General`}),(0,v.jsx)(`td`,{className:`p-2.5 text-right font-mono text-slate-400`,children:`-`}),(0,v.jsx)(`td`,{className:`p-2.5 text-right font-mono font-bold`,children:f(b.amount)})]})]})]})}),(0,v.jsxs)(`div`,{className:`bg-slate-50 border-2 border-slate-900 text-slate-900 p-3.5 rounded-lg flex items-center justify-between shadow-xs`,children:[(0,v.jsxs)(`span`,{className:`text-xs font-black uppercase tracking-wider text-slate-900`,children:[`TOTAL AMOUNT `,P?`RECEIVED`:`PAID`]}),(0,v.jsx)(`span`,{className:`text-2xl font-black font-mono tracking-tight text-slate-900`,children:f(b.amount)})]}),b.attachments&&b.attachments.length>0&&(0,v.jsxs)(`div`,{className:`no-print p-3 bg-slate-50 border border-slate-300 rounded-lg space-y-2`,children:[(0,v.jsxs)(`div`,{className:`flex items-center justify-between text-xs font-bold text-slate-700`,children:[(0,v.jsxs)(`span`,{className:`flex items-center gap-1.5 text-blue-700`,children:[(0,v.jsx)(e,{size:13}),` Attached Purchase / Receipt Evidence (`,b.attachments.length,`)`]}),(0,v.jsxs)(`button`,{type:`button`,onClick:()=>m(b.attachments,`Voucher_${b.voucherNo}_Receipt`),className:`text-[11px] font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer`,children:[(0,v.jsx)(s,{size:12}),` Download All Receipts`]})]}),(0,v.jsx)(`div`,{className:`flex items-center gap-2 overflow-x-auto pt-1`,children:b.attachments.map((e,t)=>{let n=typeof e==`string`?e:e.url,r=typeof e==`object`&&e.originalName?e.originalName:`Receipt_${t+1}.jpg`;return(0,v.jsxs)(`div`,{className:`relative group shrink-0`,children:[(0,v.jsx)(`img`,{src:n,alt:`Receipt ${t+1}`,className:`w-16 h-16 rounded object-cover border border-slate-300 hover:border-blue-500 cursor-pointer transition`,onClick:()=>p(n,r),title:`Click to download receipt`}),(0,v.jsx)(`button`,{type:`button`,onClick:()=>p(n,r),className:`absolute bottom-1 right-1 p-1 rounded bg-black/80 hover:bg-emerald-600 text-white transition shadow cursor-pointer`,title:`Download this receipt`,children:(0,v.jsx)(s,{size:10})})]},t)})})]})]}),(0,v.jsxs)(`div`,{className:`pt-6 space-y-4 border-t border-slate-300`,children:[(0,v.jsxs)(`div`,{className:`grid grid-cols-2 gap-8 border border-slate-300 rounded-lg p-4 bg-slate-50`,children:[(0,v.jsxs)(`div`,{className:`text-center space-y-1`,children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-bold text-slate-500 border-b border-slate-300 pb-1 mb-2`,children:`Prepared By`}),(0,v.jsx)(`img`,{src:g,alt:`Sarfraz Khan Signature`,className:`h-12 mx-auto object-contain`}),(0,v.jsx)(`div`,{className:`text-xs font-black text-slate-900 mt-1`,children:`Sarfraz Khan`}),(0,v.jsx)(`div`,{className:`text-[10px] text-slate-500 font-semibold`,children:`Accountant (Data Entry) & Operations`})]}),(0,v.jsxs)(`div`,{className:`text-center space-y-1`,children:[(0,v.jsx)(`div`,{className:`text-[10px] uppercase font-bold text-slate-500 border-b border-slate-300 pb-1 mb-2`,children:`Checked & Approved By`}),(0,v.jsx)(`img`,{src:_,alt:`Khurshid Anwar Signature`,className:`h-12 mx-auto object-contain`}),(0,v.jsx)(`div`,{className:`text-xs font-black text-slate-900 mt-1`,children:`Khurshid Anwar`}),(0,v.jsx)(`div`,{className:`text-[10px] text-slate-500 font-semibold`,children:`Financial Auditor & Manager`})]})]}),(0,v.jsxs)(`div`,{className:`text-center text-[10px] font-semibold text-slate-500 pt-1`,children:[`Pixx Technologies Financial Systems • System Printed Document • Generated on `,new Date().toLocaleString(`en-GB`)]})]})]})})]}),(0,v.jsx)(`style`,{children:`
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm 10mm;
          }

          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }

          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            font-size: 10pt !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          /* Hide modal backdrop, navigation and screen controls */
          .no-print,
          .no-print * {
            display: none !important;
            visibility: hidden !important;
          }

          /* Force printable voucher to top left of print page */
          #printable-voucher-area,
          .printable-a4-voucher {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100vw !important;
            max-width: 210mm !important;
            height: 100vh !important;
            min-height: 270mm !important;
            margin: 0 !important;
            padding: 6mm !important;
            box-shadow: none !important;
            border: none !important;
            background: #ffffff !important;
            color: #000000 !important;
            z-index: 999999 !important;
            box-sizing: border-box !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
          }

          .printable-a4-voucher,
          .printable-a4-voucher * {
            visibility: visible !important;
          .printable-a4-voucher span,
          .printable-a4-voucher div,
          .printable-a4-voucher strong,
          .printable-a4-voucher td,
          .printable-a4-voucher th {
            color: #000000 !important;
          }

          /* Total Banner high contrast print styling */
          .printable-a4-voucher .bg-slate-50 {
            background-color: #f8fafc !important;
            border: 2px solid #000000 !important;
          }

          .printable-a4-voucher .bg-slate-50 *,
          .printable-a4-voucher .bg-slate-50 span {
            color: #000000 !important;
          }

          /* High contrast solid borders */
          .printable-a4-voucher .border,
          .printable-a4-voucher .border-b,
          .printable-a4-voucher .border-t,
          .printable-a4-voucher .border-b-2,
          .printable-a4-voucher .border-slate-300,
          .printable-a4-voucher .border-slate-200 {
            border-color: #000000 !important;
          }

          .printable-a4-voucher table {
            border: 1px solid #000000 !important;
            border-collapse: collapse !important;
          }

          .printable-a4-voucher th,
          .printable-a4-voucher td {
            border: 1px solid #000000 !important;
            color: #000000 !important;
          }

          .printable-a4-voucher .bg-slate-50,
          .printable-a4-voucher .bg-slate-100 {
            background-color: #f8fafc !important;
            border-color: #000000 !important;
          }
        }
      `})]})}export{y as t};