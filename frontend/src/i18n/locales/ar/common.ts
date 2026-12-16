/**
 * الكلمات المشتركة بين كل الشاشات: الأفعال، مفردات النماذج، والقواعد التي
 * تلجأ إليها كل صفحة. القيم العربية هي ترجمة للقيم الإنجليزية لا إعادة صياغة
 * لها.
 */
const common = {
  actions: {
    save: 'حفظ',
    saving: 'جارٍ الحفظ…',
    create: 'إنشاء',
    creating: 'جارٍ الإنشاء…',
    add: 'إضافة',
    edit: 'تعديل',
    archive: 'أرشفة',
    archived: 'مؤرشف',
    restore: 'استعادة',
    restored: 'تمت الاستعادة',
    remove: 'إزالة',
    delete: 'حذف',
    cancel: 'إلغاء',
    back: 'رجوع',
    close: 'إغلاق',
    confirm: 'تأكيد',
    search: 'بحث',
    retry: 'إعادة المحاولة',
    reset: 'إعادة الضبط',
    done: 'تم',
    view: 'عرض',
    loading: 'جارٍ التحميل…',
    next: 'التالي',
    previous: 'السابق',
    showTable: 'عرض كجدول',
    showChart: 'عرض كرسم بياني',
    exportCsv: 'تصدير CSV',
  },
  labels: {
    label: 'البند',
    value: 'القيمة',
  },
  form: {
    requiredMarker: '*',
    showArchived: 'إظهار المؤرشف',
    clearFilters: 'مسح الفلاتر',
  },
  loading: {
    generic: 'جارٍ التحميل…',
  },
  states: {
    loading: 'جارٍ التحميل…',
  },
  status: {
    active: 'نشط',
    archived: 'مؤرشف',
  },
  codes: {
    scanModalTitle: 'مسح سريع',
    scanInputLabel: 'الباركود أو رمز QR أو رمز الصنف أو رقم المستند',
    scanInputPlaceholder: 'امسح بالماسح الضوئي أو أدخل الرمز…',
    lookup: 'بحث',
    useCamera: 'استخدام الكاميرا',
    stopCamera: 'إيقاف الكاميرا',
    startingCamera: 'جارٍ تشغيل الكاميرا…',
    cameraHint: 'وجّه الكاميرا نحو أي رمز QR أو باركود.',
    cameraFeedAria: 'معاينة مباشرة للكاميرا لمسح الباركود ورمز QR',
    switchCamera: 'تبديل الكاميرا',
    cameraUnsupported: 'مسح الكاميرا غير مدعوم في هذا المتصفح. استخدم الماسح الضوئي أو الإدخال اليدوي.',
    cameraDenied: 'تم رفض الوصول إلى الكاميرا. اسمح بالوصول أو أدخل الرمز يدوياً.',
    cameraUnavailable: 'تعذر تشغيل الكاميرا. تأكد من اتصال الكاميرا.',
    notFound: 'لم يتم العثور على سجل مطابق للرمز «{{code}}».',
    noPermission: 'ليس لديك صلاحية لعرض هذا السجل.',
    openProduct: 'فتح المنتج',
    openInvoice: 'فتح الفاتورة',
    recordPayment: 'تسجيل دفعة',
    staffBadgeAria: 'بطاقة الموظف لـ {{name}}',
    staffQrAria: 'رمز QR لبطاقة الموظف {{code}}',
    staffBarcodeAria: 'باركود بطاقة الموظف {{code}}',
    staffBadgeCode: 'رمز بطاقة الموظف',
    printBadge: 'طباعة البطاقة',
    downloadSvg: 'تنزيل SVG',
    downloadPng: 'تنزيل PNG',
  },
};

export default common;
