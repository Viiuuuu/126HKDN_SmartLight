-- =====================================================================
-- Migration: Bo sung giam sat ac quy du phong cho tu chieu sang
--   * TuChieuSang.dungLuongAcQuy   : % ac quy con lai (snapshot moi nhat, HES tu tinh)
--   * DuLieuGiamSatTu.dienApAcQuy  : dien ap ac quy (V) theo tung lan do
--   * CauHinhCanhBao AC_QUY_SAP_CAN: nguong chuyen sang don vi V (mac dinh 11.50V)
-- Chay duoc nhieu lan (idempotent). HES Service cung tu ap dung khi khoi dong.
-- =====================================================================
USE dbSmartLight;
GO

IF COL_LENGTH('dbo.TuChieuSang', 'dungLuongAcQuy') IS NULL
BEGIN
    ALTER TABLE dbo.TuChieuSang
    ADD dungLuongAcQuy TINYINT NULL
        CONSTRAINT CK_Tu_DungLuongAcQuy CHECK (dungLuongAcQuy BETWEEN 0 AND 100);
END
GO

IF COL_LENGTH('dbo.DuLieuGiamSatTu', 'dienApAcQuy') IS NULL
BEGIN
    ALTER TABLE dbo.DuLieuGiamSatTu
    ADD dienApAcQuy DECIMAL(5,2) NULL
        CONSTRAINT CK_DuLieuGiamSatTu_DienApAcQuy CHECK (dienApAcQuy >= 0);
END
GO

-- Nguong cu (1.00) khong mang y nghia don vi -> chuyen sang 11.50V.
-- Chi doi khi gia tri con la nguong cu (< 5V) de khong ghi de cau hinh nguoi dung da chinh.
UPDATE dbo.CauHinhCanhBao
SET nguongGiaTri = 11.50,
    ngayCapNhat = GETDATE()
WHERE loaiCanhBao = 'AC_QUY_SAP_CAN'
  AND (nguongGiaTri IS NULL OR nguongGiaTri < 5);
GO
