import multer from "multer";
import AppError from "../../helpers/AppError.js";

const MAX_HOLIDAY_IMPORT_SIZE = 2 * 1024 * 1024;

// Some browsers/OSes report .xlsx uploads as a generic binary type; the
// workbook parser still rejects anything that is not a real .xlsx file.
const XLSX_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
]);

const INVALID_FILE_TYPE = "SLA_HOLIDAY_IMPORT_INVALID_FILE_TYPE";

const fileFilter = (req, file, callback) => {
  const isXlsxExtension = /\.xlsx$/i.test(file.originalname ?? "");

  if (!isXlsxExtension || !XLSX_MIME_TYPES.has(file.mimetype)) {
    return callback(
      AppError.badRequest("Only .xlsx Excel files are allowed.", {
        code: INVALID_FILE_TYPE,
      }),
    );
  }

  return callback(null, true);
};

const holidayExcelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_HOLIDAY_IMPORT_SIZE,
    files: 1,
  },
  fileFilter,
});

/** Converts multer errors into client-facing application errors. */
function toUploadError(error) {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return new AppError({
        message: "The Excel file must not exceed 2 MB.",
        statusCode: 413,
        code: "SLA_HOLIDAY_IMPORT_FILE_TOO_LARGE",
      });
    }

    return AppError.badRequest(error.message, {
      code: `SLA_HOLIDAY_IMPORT_${error.code}`,
    });
  }

  return error;
}

/**
 * Express middleware accepting a single .xlsx file in `fieldName`, with
 * upload errors mapped to 400/413 responses.
 */
function singleHolidayWorkbook(fieldName = "file") {
  const upload = holidayExcelUpload.single(fieldName);

  return (req, res, next) => {
    upload(req, res, (error) => next(error ? toUploadError(error) : undefined));
  };
}

export { MAX_HOLIDAY_IMPORT_SIZE, holidayExcelUpload, singleHolidayWorkbook };
