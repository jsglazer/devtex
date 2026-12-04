//! Printing (Update011). The frontend decides what to print: the source or
//! the live preview is laid out in the page's print stylesheet and printed
//! from the webview; a compiled PDF is printed as a PDF (PDFKit on macOS,
//! UIPrintInteractionController on iOS) so it keeps its vector quality.
//! Both show the system print panel.

/// Page margins, in points (half an inch).
#[cfg(target_os = "macos")]
const MARGIN: f64 = 36.0;

#[cfg(target_os = "macos")]
mod mac {
    use std::cell::RefCell;

    use objc2::rc::Retained;
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSPrintInfo, NSPrintOperation, NSPrintingPaginationMode, NSWindow};
    use objc2_foundation::NSData;
    use objc2_pdf_kit::{PDFDocument, PDFPrintScalingMode};
    use objc2_web_kit::WKWebView;

    thread_local! {
        /// The PDF being printed: kept alive while its print sheet is open.
        static PRINTING: RefCell<Option<Retained<PDFDocument>>> = const { RefCell::new(None) };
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

    /// Print PDF bytes with PDFKit, scaled down to fit the paper.
    ///
    /// # Safety
    /// `wk` must point to a live WKWebView and this must run on the main thread.
    pub unsafe fn print_pdf(wk: *mut std::ffi::c_void, bytes: &[u8]) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("printing must run on the main thread")?;
        // SAFETY: guaranteed by the caller.
        let wk: &WKWebView = unsafe { &*(wk as *const WKWebView) };
        let data = NSData::with_bytes(bytes);
        // SAFETY: PDFKit/AppKit calls on the main thread.
        unsafe {
            let doc = PDFDocument::initWithData(PDFDocument::alloc(), &data)
                .ok_or("not a readable PDF")?;
            let op = doc
                .printOperationForPrintInfo_scalingMode_autoRotate(
                    Some(&print_info()),
                    PDFPrintScalingMode::PageScaleDownToFit,
                    true,
                    mtm,
                )
                .ok_or("PDFKit could not print this PDF")?;
            PRINTING.with(|p| *p.borrow_mut() = Some(doc));
            run(&op, wk.window());
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
pub use mac::{print_pdf, print_webview};
