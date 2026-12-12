//! Printing (Update011). The frontend decides what to print: the source or
//! the live preview is laid out in the page's print stylesheet and printed
//! from the webview; a compiled PDF is printed as a PDF (PDFKit pages on
//! macOS, UIPrintInteractionController on iOS) so it keeps its vector quality.
//! Both show the system print panel.
//!
//! Update014: on macOS the PDF's pages are put on the paper here ([`place`])
//! and not by PDFKit's own print operation. That one lays pages out inside the
//! print margins plus the printer's unprintable edges, which pushed the header
//! down and the foot to the bottom edge of the paper.

/// Where a PDF page goes on the paper, in points from the bottom left corner.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    /// Turned 90° anticlockwise (a landscape page on portrait paper, or the reverse).
    pub turned: bool,
}

/// Centre a `page` (width, height) on the `paper` at its actual size, so it
/// keeps the document's own margins; a page larger than the paper is shrunk to
/// fit, and never enlarged. `zoom` is the Scale set in the print panel (1 = 100%).
pub fn place(page: (f64, f64), paper: (f64, f64), zoom: f64) -> Placement {
    let turned = (page.0 > page.1 && paper.0 < paper.1) || (page.0 < page.1 && paper.0 > paper.1);
    let (w, h) = if turned { (page.1, page.0) } else { page };
    let scale = (paper.0 / w).min(paper.1 / h).min(1.0) * zoom;
    Placement {
        x: (paper.0 - w * scale) / 2.0,
        y: (paper.1 - h * scale) / 2.0,
        scale,
        turned,
    }
}

/// Page margins of the source and the live preview, in points (half an inch).
#[cfg(target_os = "macos")]
const MARGIN: f64 = 36.0;

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2::runtime::NSObjectProtocol;
    use objc2::{
        define_class, msg_send, AllocAnyThread, DefinedClass, MainThreadMarker, MainThreadOnly,
    };
    use objc2_app_kit::{
        NSGraphicsContext, NSPaperOrientation, NSPrintInfo, NSPrintOperation, NSPrintPanelOptions,
        NSPrintingPaginationMode, NSView, NSWindow,
    };
    use objc2_core_graphics::CGContext;
    use objc2_foundation::{
        NSCopying, NSData, NSInteger, NSPoint, NSRange, NSRangePointer, NSRect, NSSize, NSString,
    };
    use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPage};
    use objc2_web_kit::WKWebView;

    /// A PDF page's size as it is shown (its /Rotate applied).
    fn shown_size(page: &PDFPage) -> (f64, f64) {
        // SAFETY: plain PDFKit getters on a live page.
        let (size, rotation) = unsafe {
            (
                page.boundsForBox(PDFDisplayBox::CropBox).size,
                page.rotation(),
            )
        };
        if rotation.rem_euclid(180) == 90 {
            (size.height, size.width)
        } else {
            (size.width, size.height)
        }
    }

    define_class!(
        /// The view AppKit prints: one cell the size of the paper per PDF
        /// page, stacked upwards, so a printed page is a whole sheet.
        // SAFETY: NSView has no subclassing requirements; no Drop impl.
        #[unsafe(super(NSView))]
        #[thread_kind = MainThreadOnly]
        #[name = "DevTexPdfPrintView"]
        #[ivars = Retained<PDFDocument>]
        struct PdfPrintView;

        // SAFETY: NSObjectProtocol has no safety requirements.
        unsafe impl NSObjectProtocol for PdfPrintView {}

        impl PdfPrintView {
            #[unsafe(method(knowsPageRange:))]
            fn knows_page_range(&self, range: NSRangePointer) -> bool {
                // SAFETY: plain PDFKit getter.
                let count = unsafe { self.ivars().pageCount() };
                let paper = self.paper();
                self.setFrameSize(NSSize::new(paper.width, paper.height * count as f64));
                // SAFETY: AppKit passes a valid pointer to fill in.
                unsafe { range.write(NSRange::new(1, count)) };
                true
            }

            #[unsafe(method(rectForPage:))]
            fn rect_for_page(&self, page: NSInteger) -> NSRect {
                let paper = self.paper();
                NSRect::new(
                    NSPoint::new(0.0, (page - 1) as f64 * paper.height),
                    paper,
                )
            }

            /// Each printed rectangle is a whole sheet, so it goes in the paper's corner.
            #[unsafe(method(locationOfPrintRect:))]
            fn location_of_print_rect(&self, _rect: NSRect) -> NSPoint {
                NSPoint::ZERO
            }

            #[unsafe(method(drawRect:))]
            fn draw_rect(&self, dirty: NSRect) {
                self.draw_page(dirty);
            }
        }
    );

    impl PdfPrintView {
        fn new(doc: Retained<PDFDocument>, mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(doc);
            // SAFETY: NSView's designated initializer.
            unsafe { msg_send![super(this), initWithFrame: NSRect::ZERO] }
        }

        /// Settings of the running print operation (the panel can change them).
        fn info(&self) -> Retained<NSPrintInfo> {
            NSPrintOperation::currentOperation(self.mtm())
                .map_or_else(NSPrintInfo::sharedPrintInfo, |op| op.printInfo())
        }

        fn paper(&self) -> NSSize {
            self.info().paperSize()
        }

        fn draw_page(&self, dirty: NSRect) {
            let paper = self.paper();
            let cell = ((dirty.origin.y + dirty.size.height / 2.0) / paper.height).floor();
            // SAFETY: PDFKit calls on the main thread; a missing page is None.
            let page = unsafe { self.ivars().pageAtIndex(cell.max(0.0) as usize) };
            let (Some(page), Some(gc)) = (page, NSGraphicsContext::currentContext()) else {
                return;
            };
            let size = shown_size(&page);
            let at = super::place(
                size,
                (paper.width, paper.height),
                // AppKit leaves the panel's Scale to a view that does its own paging
                self.info().scalingFactor(),
            );
            let cg = gc.CGContext();
            let cg = Some(&*cg);
            CGContext::save_g_state(cg);
            CGContext::translate_ctm(cg, at.x, cell * paper.height + at.y);
            CGContext::scale_ctm(cg, at.scale, at.scale);
            if at.turned {
                CGContext::translate_ctm(cg, size.1, 0.0);
                CGContext::rotate_ctm(cg, std::f64::consts::FRAC_PI_2);
            }
            // SAFETY: draws into the live print context, on the main thread.
            unsafe { page.drawWithBox_toContext(PDFDisplayBox::CropBox, &gc.CGContext()) };
            CGContext::restore_g_state(cg);
        }
    }

    fn print_info() -> Retained<NSPrintInfo> {
        let info = NSPrintInfo::sharedPrintInfo();
        info.setTopMargin(super::MARGIN);
        info.setBottomMargin(super::MARGIN);
        info.setLeftMargin(super::MARGIN);
        info.setRightMargin(super::MARGIN);
        info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
        info.setVerticallyCentered(false);
        info
    }

    fn run(op: &NSPrintOperation, window: Option<Retained<NSWindow>>) {
        op.setShowsPrintPanel(true);
        op.setShowsProgressPanel(true);
        // SAFETY: AppKit call on the main thread with a live window; no delegate.
        unsafe {
            match window {
                Some(w) => op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                    &w,
                    None,
                    None,
                    std::ptr::null_mut(),
                ),
                None => {
                    op.runOperation();
                }
            }
        }
    }

    /// Print the webview's content. `wk` is the WKWebView pointer Tauri hands out.
    ///
    /// # Safety
    /// `wk` must point to a live WKWebView and this must run on the main thread.
    pub unsafe fn print_webview(wk: *mut std::ffi::c_void) {
        // SAFETY: guaranteed by the caller.
        let wk: &WKWebView = unsafe { &*(wk as *const WKWebView) };
        // SAFETY: AppKit/WebKit calls on the main thread.
        unsafe {
            let op = wk.printOperationWithPrintInfo(&print_info());
            // without a frame WKWebView prints blank pages
            if let Some(view) = op.view() {
                view.setFrame(wk.bounds());
            }
            run(&op, wk.window());
        }
    }

    /// The print operation for PDF bytes (see [`super::place`]).
    pub fn pdf_operation(
        bytes: &[u8],
        name: &str,
        mtm: MainThreadMarker,
    ) -> Result<Retained<NSPrintOperation>, String> {
        let data = NSData::with_bytes(bytes);
        // SAFETY: PDFKit calls on the main thread.
        let doc = unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }
            .ok_or("not a readable PDF")?;
        // SAFETY: as above.
        let first = unsafe { doc.pageAtIndex(0) }.ok_or("the PDF has no pages")?;
        // SAFETY: as above. PDFKit draws every annotation, so drop links
        // (hyperref's coloured boxes) and those marked as not printing; this is
        // a copy of the PDF in memory, the file is untouched.
        unsafe {
            for i in 0..doc.pageCount() {
                let Some(page) = doc.pageAtIndex(i) else {
                    continue;
                };
                for a in page.annotations() {
                    if !a.shouldPrint() || a.r#type().is_some_and(|t| t.to_string() == "Link") {
                        page.removeAnnotation(&a);
                    }
                }
            }
        }
        let info = NSPrintInfo::sharedPrintInfo().copy();
        // the PDF has its own margins
        info.setTopMargin(0.0);
        info.setBottomMargin(0.0);
        info.setLeftMargin(0.0);
        info.setRightMargin(0.0);
        let (w, h) = shown_size(&first);
        info.setOrientation(if w > h {
            NSPaperOrientation::Landscape
        } else {
            NSPaperOrientation::Portrait
        });
        let op =
            NSPrintOperation::printOperationWithView_printInfo(&PdfPrintView::new(doc, mtm), &info);
        op.setJobTitle(Some(&NSString::from_str(name)));
        let panel = op.printPanel();
        panel.setOptions(
            panel.options()
                | NSPrintPanelOptions::ShowsPaperSize
                | NSPrintPanelOptions::ShowsOrientation
                | NSPrintPanelOptions::ShowsScaling,
        );
        Ok(op)
    }

    /// Print PDF bytes at their actual size, with the PDF's own margins.
    ///
    /// # Safety
    /// `wk` must point to a live WKWebView and this must run on the main thread.
    pub unsafe fn print_pdf(
        wk: *mut std::ffi::c_void,
        bytes: &[u8],
        name: &str,
    ) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("printing must run on the main thread")?;
        let op = pdf_operation(bytes, name, mtm)?;
        // SAFETY: guaranteed by the caller.
        let wk: &WKWebView = unsafe { &*(wk as *const WKWebView) };
        run(&op, wk.window());
        Ok(())
    }
}

#[cfg(target_os = "macos")]
pub use mac::{pdf_operation, print_pdf, print_webview};

#[cfg(test)]
mod tests {
    use super::*;

    const LETTER: (f64, f64) = (612.0, 792.0);
    const A4: (f64, f64) = (595.0, 842.0);

    #[test]
    fn same_size_page_fills_the_sheet_untouched() {
        let at = place(LETTER, LETTER, 1.0);
        assert_eq!((at.x, at.y, at.scale, at.turned), (0.0, 0.0, 1.0, false));
    }

    #[test]
    fn a_larger_page_shrinks_to_fit_centred() {
        let at = place(A4, LETTER, 1.0);
        assert!((at.scale - 792.0 / 842.0).abs() < 1e-9);
        assert!((at.x - (612.0 - 595.0 * at.scale) / 2.0).abs() < 1e-9);
        assert!(at.y.abs() < 1e-9);
    }

    #[test]
    fn a_smaller_page_is_centred_not_enlarged() {
        let at = place((300.0, 400.0), LETTER, 1.0);
        assert_eq!((at.x, at.y, at.scale), (156.0, 196.0, 1.0));
    }

    #[test]
    fn a_landscape_page_turns_on_portrait_paper() {
        let at = place((792.0, 612.0), LETTER, 1.0);
        assert_eq!((at.x, at.y, at.scale, at.turned), (0.0, 0.0, 1.0, true));
        assert!(!place((792.0, 612.0), (792.0, 612.0), 1.0).turned);
    }

    #[test]
    fn the_panel_scale_applies_around_the_centre() {
        let at = place(LETTER, LETTER, 0.5);
        assert_eq!((at.x, at.y, at.scale), (153.0, 198.0, 0.5));
    }
}
