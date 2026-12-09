
IF EXISTS (SELECT * FROM sys.databases WHERE name = 'dbSmartLight')
BEGIN
    USE master
    ALTER DATABASE dbSmartLight SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE dbSmartLight
END;
GO

CREATE DATABASE dbSmartLight
GO
ALTER DATABASE dbSmartLight SET READ_COMMITTED_SNAPSHOT ON;
GO
USE dbSmartLight
GO
-- ============================================================
-- PHẦN 1: TẠO CÁC BẢNG
-- ============================================================
-- 1. Khu vuc
CREATE TABLE KhuVuc (
    maKhuVuc CHAR(5) PRIMARY KEY,
    tenPhuongXa NVARCHAR(100) NOT NULL,
    moTa NVARCHAR(255),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    CONSTRAINT CK_KhuVuc_Ten CHECK (LEN(LTRIM(RTRIM(tenPhuongXa))) > 0)
);

-- 2. Tu chieu sang
CREATE TABLE TuChieuSang (
    maTu CHAR(10) PRIMARY KEY,
    tenTu NVARCHAR(100) NOT NULL,
    diaChi NVARCHAR(255) NOT NULL,
    viDo DECIMAL(10,7) CHECK (viDo BETWEEN -90 AND 90),
    kinhDo DECIMAL(10,7) CHECK (kinhDo BETWEEN -180 AND 180),
    trangThaiHoatDong BIT NOT NULL DEFAULT 0, -- 0: Offline, 1: Online
    nguonChinh BIT NOT NULL DEFAULT 1,        -- 0: Mat dien luoi, 1: Dang cap dien luoi
    nguonPhu TINYINT NOT NULL DEFAULT 0
        CHECK (nguonPhu IN (0,1,2)),          -- 0: Khong hoat dong, 1: Dang hoat dong, 2: Sap can
    dungLuongAcQuy TINYINT NULL
        CHECK (dungLuongAcQuy BETWEEN 0 AND 100), -- % ac quy con lai (snapshot moi nhat do HES tinh tu dienApAcQuy, khong nhap tay)
    lanKetNoiCuoi DATETIME,
    cheDoVanHanh TINYINT NOT NULL DEFAULT 0
        CHECK (cheDoVanHanh IN (0,1,2)), -- 0: Chua xac dinh, 1: Thu cong, 2: Tu dong
    maIMEI VARCHAR(50),                -- Ma IMEI thiet bi that / simulator, neu co
    moTa NVARCHAR(255),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    maKhuVuc CHAR(5) NOT NULL FOREIGN KEY REFERENCES KhuVuc(maKhuVuc),
    CONSTRAINT CK_Tu_BoNguon CHECK (
        (nguonChinh = 1 AND nguonPhu = 0)
        OR (nguonChinh = 0 AND nguonPhu IN (1,2))
    ),
    CONSTRAINT CK_Tu_ToaDo CHECK (
        (viDo IS NULL AND kinhDo IS NULL)
        OR (viDo IS NOT NULL AND kinhDo IS NOT NULL)
    ),
    CONSTRAINT CK_Tu_Ten CHECK (LEN(LTRIM(RTRIM(tenTu))) > 0),
    CONSTRAINT CK_Tu_DiaChi CHECK (LEN(LTRIM(RTRIM(diaChi))) > 0)
);
GO
CREATE UNIQUE INDEX UX_Tu_MaIMEI ON TuChieuSang(maIMEI)
WHERE maIMEI IS NOT NULL;
GO

-- 3. Du lieu giam sat tu: moi ban ghi la mot lan do
CREATE TABLE DuLieuGiamSatTu (
    maDuLieu BIGINT IDENTITY(1,1) PRIMARY KEY,
    dienApPha1 DECIMAL(6,2) CHECK (dienApPha1 >= 0),
    dienApPha2 DECIMAL(6,2) CHECK (dienApPha2 >= 0),
    dienApPha3 DECIMAL(6,2) CHECK (dienApPha3 >= 0),
    dongDienPha1 DECIMAL(7,2) CHECK (dongDienPha1 >= 0),
    dongDienPha2 DECIMAL(7,2) CHECK (dongDienPha2 >= 0),
    dongDienPha3 DECIMAL(7,2) CHECK (dongDienPha3 >= 0),
    congSuat DECIMAL(10,3) CHECK (congSuat >= 0), -- kW
    dienNang DECIMAL(15,3) CHECK (dienNang >= 0), -- kWh, chi so tich luy
    dienApAcQuy DECIMAL(5,2) NULL CHECK (dienApAcQuy >= 0), -- V, dien ap ac quy du phong tai thoi diem do
    thoiGianDo DATETIME NOT NULL DEFAULT GETDATE(),
    maTu CHAR(10) NOT NULL FOREIGN KEY REFERENCES TuChieuSang(maTu)
);
GO
CREATE INDEX IX_DuLieuGiamSatTu_MaTu_ThoiGian
ON DuLieuGiamSatTu(maTu, thoiGianDo DESC);
GO

-- 4. Tuyen chieu sang: moi tu co nhieu tuyen
CREATE TABLE TuyenChieuSang (
    maTuyen CHAR(10) PRIMARY KEY,
    tenTuyen NVARCHAR(100) NOT NULL,
    viTri NVARCHAR(255) NOT NULL,
    trangThaiHoatDong TINYINT NOT NULL DEFAULT 0
        CHECK (trangThaiHoatDong IN (0,1,2)), -- 0: Khong hoat dong, 1: Hoat dong, 2: Su co
    moTa NVARCHAR(255),
    chieuDai INT CHECK (chieuDai > 0),   -- met; de NULL neu chua co
    hinhDangGeoJson NVARCHAR(MAX), -- GeoJSON LineString, coordinates [kinhDo, viDo]
    mucSangHienTai TINYINT CHECK (mucSangHienTai BETWEEN 0 AND 100),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    maTu CHAR(10) NOT NULL FOREIGN KEY REFERENCES TuChieuSang(maTu),
    CONSTRAINT CK_Tuyen_Ten CHECK (LEN(LTRIM(RTRIM(tenTuyen))) > 0),
    CONSTRAINT CK_Tuyen_ViTri CHECK (LEN(LTRIM(RTRIM(viTri))) > 0)
);

-- 5. Diem den: moi diem den thuoc mot tuyen
CREATE TABLE DiemDen (
    maDen CHAR(10) PRIMARY KEY,
    tenDen NVARCHAR(100) NOT NULL,
    loaiBongDen NVARCHAR(50),
    viTri NVARCHAR(255) NOT NULL,
    viDo DECIMAL(10,7) CHECK (viDo BETWEEN -90 AND 90),
    kinhDo DECIMAL(10,7) CHECK (kinhDo BETWEEN -180 AND 180),
    congSuat DECIMAL(8,2) CHECK (congSuat > 0), -- cong suat dinh muc (W)
    -- Thong so moi nhat (snapshot); lich su luu tai DuLieuGiamSatDen
    dienAp DECIMAL(6,2) CHECK (dienAp >= 0),
    dongDien DECIMAL(7,3) CHECK (dongDien >= 0),
    congSuatThucTe DECIMAL(8,2) CHECK (congSuatThucTe >= 0),
    nhietDoLed DECIMAL(5,2) CHECK (nhietDoLed BETWEEN -40 AND 150),
    lanDoCuoi DATETIME,
    doSang TINYINT CHECK (doSang BETWEEN 0 AND 100),
    trangThaiHoatDong TINYINT NOT NULL DEFAULT 0
        CHECK (trangThaiHoatDong IN (0,1,2)), -- 0: Khong hoat dong, 1: Hoat dong, 2: Su co
    maIMEI VARCHAR(50),                -- Ma IMEI thiet bi den that / simulator, neu co
    moTa NVARCHAR(255),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    maTuyen CHAR(10) NOT NULL FOREIGN KEY REFERENCES TuyenChieuSang(maTuyen),
    CONSTRAINT CK_DiemDen_ToaDo CHECK (
        (viDo IS NULL AND kinhDo IS NULL)
        OR (viDo IS NOT NULL AND kinhDo IS NOT NULL)
    ),
    CONSTRAINT CK_DiemDen_Ten CHECK (LEN(LTRIM(RTRIM(tenDen))) > 0),
    CONSTRAINT CK_DiemDen_ViTri CHECK (LEN(LTRIM(RTRIM(viTri))) > 0)
);
GO
CREATE UNIQUE INDEX UX_DiemDen_MaIMEI ON DiemDen(maIMEI)
WHERE maIMEI IS NOT NULL;
GO

-- 6. Vai tro
CREATE TABLE VaiTro (
    maVaiTro INT IDENTITY(1,1) PRIMARY KEY,
    tenVaiTro NVARCHAR(50) NOT NULL UNIQUE,
    moTa NVARCHAR(255),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME
);

-- 7. Quyen han
CREATE TABLE QuyenHan (
    maQuyenHan INT IDENTITY(1,1) PRIMARY KEY,
    tenQuyenHan NVARCHAR(100) NOT NULL UNIQUE,
    moTa NVARCHAR(255),
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME
);

-- 8. Vai tro - Quyen han: co ban ghi = co quyen xem
CREATE TABLE VaiTro_QuyenHan (
    maQuyenHan INT NOT NULL,
    maVaiTro INT NOT NULL,
    duocCapNhat BIT NOT NULL DEFAULT 0, -- 0: Chi xem, 1: Duoc them/sua theo chuc nang
    PRIMARY KEY (maQuyenHan, maVaiTro),
    FOREIGN KEY (maQuyenHan) REFERENCES QuyenHan(maQuyenHan),
    FOREIGN KEY (maVaiTro) REFERENCES VaiTro(maVaiTro)
);

-- 9. Nguoi dung
CREATE TABLE NguoiDung (
    maNguoiDung CHAR(6) PRIMARY KEY,
    tenDangNhap VARCHAR(50) NOT NULL UNIQUE,
    matKhau VARCHAR(255) NOT NULL, -- chi luu password hash
    hoTen NVARCHAR(100) NOT NULL,
    ngaySinh DATE NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE CHECK (email LIKE '%_@_%._%'),
    soDienThoai VARCHAR(15) NOT NULL UNIQUE,
    trangThaiTaiKhoan TINYINT NOT NULL DEFAULT 1
        CHECK (trangThaiTaiKhoan IN (0,1,2)), -- 0: Nghi, 1: Hoat dong, 2: Khoa
    lanDangNhapCuoi DATETIME,
    daXoa BIT NOT NULL DEFAULT 0,
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    maVaiTro INT NOT NULL FOREIGN KEY REFERENCES VaiTro(maVaiTro),
    maKhuVuc CHAR(5) FOREIGN KEY REFERENCES KhuVuc(maKhuVuc)
);

-- 10. Phien dang nhap
CREATE TABLE PhienDangNhap (
    maPhien BIGINT IDENTITY(1,1) PRIMARY KEY,
    maRefreshToken VARCHAR(64) NOT NULL UNIQUE, -- bam SHA-256 dang HEX
    thoiGianDangNhap DATETIME NOT NULL DEFAULT GETDATE(),
    thoiGianHetHan DATETIME NOT NULL,
    thoiGianDangXuat DATETIME,
    daThuHoi BIT NOT NULL DEFAULT 0,
	-- 0: Phiên chưa bị thu hồi
    -- 1: Phiên đã bị thu hồi
    maNguoiDung CHAR(6) NOT NULL FOREIGN KEY REFERENCES NguoiDung(maNguoiDung),
    CONSTRAINT CK_Phien_HetHan CHECK (thoiGianHetHan > thoiGianDangNhap),
    CONSTRAINT CK_Phien_DangXuat CHECK (
        thoiGianDangXuat IS NULL OR thoiGianDangXuat >= thoiGianDangNhap
    )
);

-- 11. Du lieu giam sat diem den: lich su do luong
CREATE TABLE DuLieuGiamSatDen (
    maDuLieu BIGINT IDENTITY(1,1) PRIMARY KEY,
    maDen CHAR(10) NOT NULL FOREIGN KEY REFERENCES DiemDen(maDen),
    dienAp DECIMAL(6,2) CHECK (dienAp >= 0),
    dongDien DECIMAL(7,3) CHECK (dongDien >= 0),
    congSuatThucTe DECIMAL(8,2) CHECK (congSuatThucTe >= 0),
    nhietDoLed DECIMAL(5,2) CHECK (nhietDoLed BETWEEN -40 AND 150),
    doSang TINYINT CHECK (doSang BETWEEN 0 AND 100),
    thoiGianDo DATETIME NOT NULL DEFAULT GETDATE()
);
GO
CREATE INDEX IX_GiamSatDen_MaDen_ThoiGian
ON DuLieuGiamSatDen(maDen, thoiGianDo DESC);
GO

-- 12. Lich van hanh: lich ap dung cho mot tu HOAC mot tuyen HOAC mot den
CREATE TABLE LichVanHanh (
    maLich INT IDENTITY(1,1) PRIMARY KEY,
    tenLich NVARCHAR(100) NOT NULL,
    ngayBatDau DATE NOT NULL,
    ngayKetThuc DATE,
    dangApDung BIT NOT NULL DEFAULT 0,
    maTu CHAR(10) FOREIGN KEY REFERENCES TuChieuSang(maTu),
    maTuyen CHAR(10) FOREIGN KEY REFERENCES TuyenChieuSang(maTuyen),
    maDen CHAR(10) FOREIGN KEY REFERENCES DiemDen(maDen),
    maNguoiTao CHAR(6) FOREIGN KEY REFERENCES NguoiDung(maNguoiDung),
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    CONSTRAINT CK_Lich_Ngay CHECK (ngayKetThuc IS NULL OR ngayKetThuc >= ngayBatDau),
    CONSTRAINT CK_Lich_DoiTuong CHECK (
        (CASE WHEN maTu IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maTuyen IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maDen IS NULL THEN 0 ELSE 1 END) = 1
    )
);

-- 13. Chi tiet lich: mot lich co nhieu moc gio bat/tat/DIM
CREATE TABLE ChiTietLichVanHanh (
    maChiTiet INT IDENTITY(1,1) PRIMARY KEY,
    maLich INT NOT NULL FOREIGN KEY REFERENCES LichVanHanh(maLich),
    thuTrongTuan TINYINT CHECK (thuTrongTuan BETWEEN 1 AND 7),
    -- NULL: Moi ngay; 1: Thu Hai ... 7: Chu Nhat
    gioThucHien TIME(0) NOT NULL,
    hanhDong VARCHAR(10) NOT NULL
        CHECK (hanhDong IN ('BAT', 'TAT', 'DIM')),
    mucSang TINYINT CHECK (mucSang BETWEEN 0 AND 100),
    CONSTRAINT CK_ChiTietLich_MucSang CHECK (
        (hanhDong = 'DIM' AND mucSang IS NOT NULL)
        OR (hanhDong IN ('BAT', 'TAT') AND mucSang IS NULL)
    )
);

-- 14. Lenh dieu khien: luu lenh va phan hoi tu thiet bi/simulator
CREATE TABLE LenhDieuKhien (
    maLenh BIGINT IDENTITY(1,1) PRIMARY KEY,
    maTu CHAR(10) FOREIGN KEY REFERENCES TuChieuSang(maTu),
    maTuyen CHAR(10) FOREIGN KEY REFERENCES TuyenChieuSang(maTuyen),
    maDen CHAR(10) FOREIGN KEY REFERENCES DiemDen(maDen),
    hanhDong VARCHAR(10) NOT NULL
        CHECK (hanhDong IN ('BAT', 'TAT', 'DIM')),
    mucSang TINYINT CHECK (mucSang BETWEEN 0 AND 100),
    nguonLenh TINYINT NOT NULL DEFAULT 1
        CHECK (nguonLenh IN (1,2)), -- 1: Thu cong, 2: Tu lich
    trangThaiLenh TINYINT NOT NULL DEFAULT 0
        CHECK (trangThaiLenh IN (0,1,2,3,4)),
    -- 0: Cho gui, 1: Da gui, 2: Thanh cong, 3: That bai, 4: Qua han
    thoiGianTao DATETIME NOT NULL DEFAULT GETDATE(),
    thoiGianGui DATETIME,
    thoiGianPhanHoi DATETIME,
    noiDungPhanHoi NVARCHAR(255),
    maNguoiDung CHAR(6) FOREIGN KEY REFERENCES NguoiDung(maNguoiDung),
    maLich INT FOREIGN KEY REFERENCES LichVanHanh(maLich),
    CONSTRAINT CK_Lenh_DoiTuong CHECK (
        (CASE WHEN maTu IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maTuyen IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maDen IS NULL THEN 0 ELSE 1 END) = 1
    ),
    CONSTRAINT CK_Lenh_MucSang CHECK (
        (hanhDong = 'DIM' AND mucSang IS NOT NULL)
        OR (hanhDong IN ('BAT', 'TAT') AND mucSang IS NULL)
    ),
    CONSTRAINT CK_Lenh_Nguon CHECK (
        (nguonLenh = 1 AND maNguoiDung IS NOT NULL AND maLich IS NULL)
        OR (nguonLenh = 2 AND maLich IS NOT NULL)
    )
);
GO
CREATE INDEX IX_Lenh_ThoiGian ON LenhDieuKhien(thoiGianTao DESC);
GO

-- 15. Cau hinh canh bao: quy tac canh bao don gian
CREATE TABLE CauHinhCanhBao (
    maCauHinh INT IDENTITY(1,1) PRIMARY KEY,
    tenCanhBao NVARCHAR(100) NOT NULL,
    loaiCanhBao VARCHAR(30) NOT NULL
        CHECK (loaiCanhBao IN ('MAT_KET_NOI', 'KHONG_PHAN_HOI', 'QUA_NHIET', 'MAT_DIEN_LUOI', 'AC_QUY_SAP_CAN', 'SUT_AP')),
    nguongGiaTri DECIMAL(10,2) CHECK (nguongGiaTri > 0),
    -- MAT_KET_NOI/KHONG_PHAN_HOI: so giay; QUA_NHIET: do C; SUT_AP: dien ap toi thieu (V)
    -- AC_QUY_SAP_CAN: dien ap ac quy toi thieu (V), mac dinh 11.50V
    mucDo TINYINT NOT NULL DEFAULT 1 CHECK (mucDo IN (1,2,3)),
    dangBat BIT NOT NULL DEFAULT 1,--ĐANG BẬT
    ngayTao DATETIME NOT NULL DEFAULT GETDATE(),
    ngayCapNhat DATETIME,
    CONSTRAINT CK_CauHinh_Nguong CHECK (nguongGiaTri IS NOT NULL)
);

-- 16. Canh bao: tham chieu den mot doi tuong (tu, tuyen, diem den)
CREATE TABLE CanhBao (
    maCanhBao BIGINT IDENTITY(1,1) PRIMARY KEY,
    maCauHinh INT FOREIGN KEY REFERENCES CauHinhCanhBao(maCauHinh),
    maTu CHAR(10) FOREIGN KEY REFERENCES TuChieuSang(maTu),
    maTuyen CHAR(10) FOREIGN KEY REFERENCES TuyenChieuSang(maTuyen),
    maDen CHAR(10) FOREIGN KEY REFERENCES DiemDen(maDen),
    noiDung NVARCHAR(255) NOT NULL,
    mucDo TINYINT NOT NULL DEFAULT 1 CHECK (mucDo IN (1,2,3)),
    trangThaiXuLy TINYINT NOT NULL DEFAULT 0
        CHECK (trangThaiXuLy IN (0,1)), -- 0: Chua xu ly, 1: Da xu ly
    thoiGianPhatSinh DATETIME NOT NULL DEFAULT GETDATE(),
    thoiGianXuLy DATETIME,
    ghiChuXuLy NVARCHAR(255),
    CONSTRAINT CK_CanhBao_DoiTuong CHECK (
        (CASE WHEN maTu IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maTuyen IS NULL THEN 0 ELSE 1 END) +
        (CASE WHEN maDen IS NULL THEN 0 ELSE 1 END) = 1
    ),
    CONSTRAINT CK_CanhBao_ThoiGian CHECK (
        thoiGianXuLy IS NULL OR thoiGianXuLy >= thoiGianPhatSinh
    )
);
GO
CREATE INDEX IX_CanhBao_ThoiGian ON CanhBao(thoiGianPhatSinh DESC);
GO

-- 17. Nhat ky he thong: khong xoa mem, chi cho phep truy van qua ung dung
CREATE TABLE NhatKyHeThong (
    maNhatKy BIGINT IDENTITY(1,1) PRIMARY KEY,
    maNguoiDung CHAR(6) FOREIGN KEY REFERENCES NguoiDung(maNguoiDung),
    hanhDong NVARCHAR(100) NOT NULL,
    doiTuong NVARCHAR(100),
    maDoiTuong VARCHAR(20),
    noiDung NVARCHAR(500),
    ketQua TINYINT NOT NULL DEFAULT 1 CHECK (ketQua IN (0,1)), -- 0: Loi, 1: Thanh cong
    thoiGian DATETIME NOT NULL DEFAULT GETDATE()
);
GO
CREATE INDEX IX_NhatKy_ThoiGian ON NhatKyHeThong(thoiGian DESC);
GO
-- ============================================================
-- PHẦN 2: CHÈN DỮ LIỆU
-- ============================================================
-- 1. KHU VUC: ten phuong hien hanh theo NQ 1659/NQ-UBTVQH15
INSERT INTO KhuVuc(maKhuVuc,tenPhuongXa,moTa)
SELECT v.ma, v.ten, N'Dữ liệu mẫu phục vụ kiểm thử tại thành phố Đà Nẵng'
FROM (VALUES
 ('KV001',N'Phường Hải Châu'),
 ('KV002',N'Phường Hòa Cường'),
 ('KV003',N'Phường Thanh Khê'),
 ('KV004',N'Phường An Hải')
) v(ma,ten)
WHERE NOT EXISTS (SELECT 1 FROM KhuVuc k WHERE k.maKhuVuc=v.ma);

-- 2. TU CHIEU SANG: toa do MINH HOA GAN DUNG, khong phai so lieu lap dat thuc
-- Ban dau khi chua chay gia lap: trangThaiHoatDong=0 (Offline), nguonChinh=1 (Dien luoi), nguonPhu=0 (Khong hoat dong), lanKetNoiCuoi=NULL
INSERT INTO TuChieuSang
(maTu,tenTu,diaChi,viDo,kinhDo,trangThaiHoatDong,nguonChinh,nguonPhu,
 lanKetNoiCuoi,cheDoVanHanh,maIMEI,moTa,maKhuVuc)
SELECT v.ma,v.ten,v.diaChi,v.viDo,v.kinhDo,0,1,0,
       NULL,0,v.imei,N'Tủ mô phỏng phục vụ đồ án SmartLight',v.khu
FROM (VALUES
 ('TC00001',N'Tủ Bạch Đằng 01',N'Đường Bạch Đằng, phường Hải Châu, Đà Nẵng',CAST(16.0673294 AS DECIMAL(10,7)),CAST(108.2248996 AS DECIMAL(10,7)),'SIM-TU-001','KV001'),
 ('TC00002',N'Tủ 2 Tháng 9 01',N'Đường 2 Tháng 9, phường Hòa Cường, Đà Nẵng',CAST(16.0423409 AS DECIMAL(10,7)),CAST(108.2231117 AS DECIMAL(10,7)),'SIM-TU-002','KV002'),
 ('TC00003',N'Tủ Điện Biên Phủ 01',N'Đường Điện Biên Phủ, phường Thanh Khê, Đà Nẵng',CAST(16.0657024 AS DECIMAL(10,7)),CAST(108.1937988 AS DECIMAL(10,7)),'SIM-TU-003','KV003'),
 ('TC00004',N'Tủ Võ Nguyên Giáp 01',N'Đường Võ Nguyên Giáp, phường An Hải, Đà Nẵng',CAST(16.0680336 AS DECIMAL(10,7)),CAST(108.2451573 AS DECIMAL(10,7)),'SIM-TU-004','KV004')
) v(ma,ten,diaChi,viDo,kinhDo,imei,khu)
WHERE NOT EXISTS (SELECT 1 FROM TuChieuSang t WHERE t.maTu=v.ma);

-- 3. TUYEN CHIEU SANG: moi tu co the quan ly nhieu tuyen
-- Ban dau khi chua chay gia lap: trangThaiHoatDong=0 (Chua xac dinh), mucSangHienTai=0
INSERT INTO TuyenChieuSang
(maTuyen,tenTuyen,viTri,trangThaiHoatDong,chieuDai,mucSangHienTai,maTu,hinhDangGeoJson)
SELECT v.ma,v.ten,v.viTri,0,v.chieuDai,0,v.maTu,v.hinhDangGeoJson
FROM (VALUES
 ('TCS00001',N'Tuyến Bạch Đằng A',N'Đoạn mô phỏng trên đường Bạch Đằng',500,'TC00001',N'{"type":"LineString","coordinates":[[108.224900,16.067329],[108.224921,16.067723],[108.224928,16.067819]]}'),
 ('TCS00002',N'Tuyến Bạch Đằng B',N'Đoạn mô phỏng thứ hai trên đường Bạch Đằng',400,'TC00001',N'{"type":"LineString","coordinates":[[108.224928,16.067819],[108.224950,16.068190],[108.224969,16.068504]]}'),
 ('TCS00003',N'Tuyến 2 Tháng 9',N'Đoạn mô phỏng trên đường 2 Tháng 9',600,'TC00002',N'{"type":"LineString","coordinates":[[108.223112,16.042341],[108.223125,16.042218],[108.223158,16.041954],[108.223166,16.041872],[108.223168,16.041786],[108.223330,16.041807],[108.223293,16.041966],[108.223281,16.042053],[108.223220,16.042557],[108.223034,16.044123],[108.223025,16.044252],[108.223002,16.044418],[108.222857,16.044406],[108.222880,16.044236],[108.222945,16.043675]]}'),
 ('TCS00004',N'Tuyến Điện Biên Phủ',N'Đoạn mô phỏng trên đường Điện Biên Phủ',450,'TC00003',N'{"type":"LineString","coordinates":[[108.193799,16.065702],[108.194169,16.065689]]}'),
 ('TCS00005',N'Tuyến Võ Nguyên Giáp',N'Đoạn mô phỏng trên đường Võ Nguyên Giáp',550,'TC00004',N'{"type":"LineString","coordinates":[[108.2451573,16.0680336],[108.2451365,16.0686305]]}')
) v(ma,ten,viTri,chieuDai,maTu,hinhDangGeoJson)
WHERE NOT EXISTS (SELECT 1 FROM TuyenChieuSang t WHERE t.maTuyen=v.ma);

-- 4. DIEM DEN: 2 diem / tuyen tai mot vai tuyen de test nhom va theo doi
-- Ban dau khi chua chay gia lap: trangThaiHoatDong=0 (Chua xac dinh), doSang=0, cac thong so dien/nhiet/lanDoCuoi deu bang 0 hoac NULL
INSERT INTO DiemDen
(maDen,tenDen,loaiBongDen,viTri,viDo,kinhDo,congSuat,
 dienAp,dongDien,congSuatThucTe,nhietDoLed,lanDoCuoi,doSang,trangThaiHoatDong,maIMEI,maTuyen)
SELECT v.ma,v.ten,N'LED',v.viTri,v.viDo,v.kinhDo,v.cs,
 0.00, 0.000, 0.00, 0.00, NULL, 0, 0, v.imei, v.maTuyen
FROM (VALUES
 ('DEN00001',N'Đèn Bạch Đằng 01',N'Đường Bạch Đằng',CAST(16.0673294 AS DECIMAL(10,7)),CAST(108.2248996 AS DECIMAL(10,7)),120.00,'SIM-DEN-001','TCS00001'),
 ('DEN00002',N'Đèn Bạch Đằng 02',N'Đường Bạch Đằng',CAST(16.0678195 AS DECIMAL(10,7)),CAST(108.2249275 AS DECIMAL(10,7)),120.00,'SIM-DEN-002','TCS00001'),
 ('DEN00003',N'Đèn Bạch Đằng 03',N'Đường Bạch Đằng',CAST(16.0685044 AS DECIMAL(10,7)),CAST(108.2249690 AS DECIMAL(10,7)),100.00,'SIM-DEN-003','TCS00002'),
 ('DEN00004',N'Đèn 2 Tháng 9 01',N'Đường 2 Tháng 9',CAST(16.0423409 AS DECIMAL(10,7)),CAST(108.2231117 AS DECIMAL(10,7)),150.00,'SIM-DEN-004','TCS00003'),
 ('DEN00005',N'Đèn 2 Tháng 9 02',N'Đường 2 Tháng 9',CAST(16.0436751 AS DECIMAL(10,7)),CAST(108.2229448 AS DECIMAL(10,7)),150.00,'SIM-DEN-005','TCS00003'),
 ('DEN00006',N'Đèn Điện Biên Phủ 01',N'Đường Điện Biên Phủ',CAST(16.0657024 AS DECIMAL(10,7)),CAST(108.1937988 AS DECIMAL(10,7)),100.00,'SIM-DEN-006','TCS00004'),
 ('DEN00007',N'Đèn Võ Nguyên Giáp 01',N'Đường Võ Nguyên Giáp',CAST(16.0680336 AS DECIMAL(10,7)),CAST(108.2451573 AS DECIMAL(10,7)),120.00,'SIM-DEN-007','TCS00005'),
 ('DEN00008',N'Đèn Võ Nguyên Giáp 02',N'Đường Võ Nguyên Giáp',CAST(16.0686305 AS DECIMAL(10,7)),CAST(108.2451365 AS DECIMAL(10,7)),120.00,'SIM-DEN-008','TCS00005')
) v(ma,ten,viTri,viDo,kinhDo,cs,imei,maTuyen)
WHERE NOT EXISTS (SELECT 1 FROM DiemDen d WHERE d.maDen=v.ma);

-- 5. VAI TRO
INSERT INTO VaiTro(tenVaiTro,moTa)
SELECT v.ten,v.moTa FROM (VALUES
 (N'Quản trị viên',N'Quản lý tài khoản, thiết bị và hệ thống'),
 (N'Nhân viên vận hành',N'Giám sát và điều khiển chiếu sáng'),
 (N'Nhân viên kỹ thuật',N'Kiểm tra và xử lý cảnh báo')
) v(ten,moTa)
WHERE NOT EXISTS (SELECT 1 FROM VaiTro x WHERE x.tenVaiTro=v.ten);

-- 6. QUYEN HAN: danh muc chuc nang, mac dinh co dong phan quyen = duoc xem
INSERT INTO QuyenHan(tenQuyenHan,moTa)
SELECT v.ten,v.moTa FROM (VALUES
 (N'Quản lý khu vực',N'Tra cứu và cập nhật khu vực'),
 (N'Quản lý tủ chiếu sáng',N'Tra cứu và cập nhật tủ'),
 (N'Quản lý tuyến chiếu sáng',N'Tra cứu và cập nhật tuyến'),
 (N'Quản lý điểm đèn',N'Tra cứu và cập nhật điểm đèn'),
 (N'Quản lý người dùng',N'Tài khoản và phân quyền'),
 (N'Giám sát và cảnh báo',N'Xem trạng thái, sự cố và cảnh báo'),
 (N'Lịch vận hành',N'Tra cứu và thiết lập lịch'),
 (N'Báo cáo thống kê',N'Xem báo cáo'),
 (N'Điều khiển thiết bị',N'Gửi lệnh bật, tắt, điều chỉnh độ sáng (DIM) tức thời tới tủ, tuyến, điểm đèn')
) v(ten,moTa)
WHERE NOT EXISTS (SELECT 1 FROM QuyenHan q WHERE q.tenQuyenHan=v.ten);

-- 7. VAI TRO - QUYEN HAN (1: duoc them/sua du lieu; 0: chi xem)
INSERT INTO VaiTro_QuyenHan(maVaiTro,maQuyenHan,duocCapNhat)
SELECT r.maVaiTro,q.maQuyenHan,
 CASE WHEN r.tenVaiTro=N'Quản trị viên' THEN 1
      WHEN r.tenVaiTro=N'Nhân viên vận hành' AND q.tenQuyenHan IN (N'Quản lý tủ chiếu sáng',N'Quản lý tuyến chiếu sáng',N'Quản lý điểm đèn',N'Giám sát và cảnh báo',N'Lịch vận hành',N'Báo cáo thống kê',N'Điều khiển thiết bị') THEN 1
      WHEN r.tenVaiTro=N'Nhân viên kỹ thuật' THEN 0
      ELSE 0 END
FROM VaiTro r CROSS JOIN QuyenHan q
WHERE (
 (r.tenVaiTro=N'Quản trị viên')
 OR (r.tenVaiTro=N'Nhân viên vận hành' AND q.tenQuyenHan IN
  (N'Quản lý khu vực',N'Quản lý tủ chiếu sáng',N'Quản lý tuyến chiếu sáng',N'Quản lý điểm đèn',N'Giám sát và cảnh báo',N'Lịch vận hành',N'Báo cáo thống kê',N'Điều khiển thiết bị'))
 OR (r.tenVaiTro=N'Nhân viên kỹ thuật' AND q.tenQuyenHan IN
  (N'Quản lý tủ chiếu sáng',N'Quản lý tuyến chiếu sáng',N'Quản lý điểm đèn',N'Giám sát và cảnh báo'))
)
AND NOT EXISTS (
 SELECT 1 FROM VaiTro_QuyenHan x
 WHERE x.maVaiTro=r.maVaiTro AND x.maQuyenHan=q.maQuyenHan
);

-- 8. NGUOI DUNG: hash ASP.NET Core Identity V3 (PBKDF2-SHA512, 100.000 vong)
-- Ba tai khoan demo co cung mat khau SmartLight@2026; doi ngay truoc khi dua len mang.
DECLARE @Hash VARCHAR(255)='AQAAAAIAAYagAAAAEFJPs71YNE08zPEc51kclvdoBPPghPhfTV2W2F+bpbfSJnlYS21nMKZSTxLR1BcqWg==';
INSERT INTO NguoiDung
(maNguoiDung,tenDangNhap,matKhau,hoTen,ngaySinh,email,soDienThoai,maVaiTro,maKhuVuc)
SELECT v.ma,v.tenDangNhap,@Hash,v.hoTen,CONVERT(DATE,v.ngaySinh),v.email,v.sdt,r.maVaiTro,v.maKhuVuc
FROM (VALUES
 ('ND0001','admin_demo',N'QTV Demo','2000-01-01','admin.demo@smartlight.example','0900000001',N'Quản trị viên',NULL),
 ('ND0002','vanhanh_demo',N'NVVH Demo','2001-02-15','vanhanh.demo@smartlight.example','0900000002',N'Nhân viên vận hành','KV001'),
 ('ND0003','kythuat_demo',N'NVKT Demo','2001-06-20','kythuat.demo@smartlight.example','0900000003',N'Nhân viên kỹ thuật','KV001')
) v(ma,tenDangNhap,hoTen,ngaySinh,email,sdt,tenVaiTro,maKhuVuc)
JOIN VaiTro r ON r.tenVaiTro=v.tenVaiTro
WHERE NOT EXISTS (SELECT 1 FROM NguoiDung u WHERE u.maNguoiDung=v.ma OR u.tenDangNhap=v.tenDangNhap);

-- 9. DU LIEU GIAM SAT TU, DU LIEU GIAM SAT DEN, CANH BAO, PHIEN DANG NHAP, LENH DIEU KHIEN:
-- Khong chen du lieu do luong mau ban dau. Tat ca cac bang nay se do Simulator va HES tu dong ghi nhan khi he thong hoat dong.

-- 10. CAU HINH CANH BAO (Danh muc quy tac he thong)
INSERT INTO CauHinhCanhBao(tenCanhBao,loaiCanhBao,nguongGiaTri,mucDo,dangBat)
SELECT v.ten,v.loai,v.nguong,v.mucDo,1
FROM (VALUES
 (N'Mất kết nối tủ trên 5 phút','MAT_KET_NOI',300.00,2),
 (N'Thiết bị không phản hồi sau 30 giây','KHONG_PHAN_HOI',30.00,2),
 (N'Nhiệt độ LED vượt 75 độ C','QUA_NHIET',75.00,3),
 (N'Mất điện lưới - Tủ chuyển sang ắc quy','MAT_DIEN_LUOI',1.00,2),
 (N'Ắc quy dự phòng của tủ sắp cạn','AC_QUY_SAP_CAN',11.50,3),
 (N'Điện áp cấp cho tủ xuống thấp dưới 185V (Sụt áp)','SUT_AP',185.00,2)
) v(ten,loai,nguong,mucDo)
WHERE NOT EXISTS (SELECT 1 FROM CauHinhCanhBao c WHERE c.tenCanhBao=v.ten);

-- 11. LICH VAN HANH: mot lich mau cho tuyen Bạch Đằng A
INSERT INTO LichVanHanh(tenLich,ngayBatDau,dangApDung,maTuyen,maNguoiTao)
SELECT N'Lịch đèn Bạch Đằng hàng ngày',CONVERT(DATE,GETDATE()),1,'TCS00001','ND0002'
WHERE NOT EXISTS (SELECT 1 FROM LichVanHanh WHERE tenLich=N'Lịch đèn Bạch Đằng hàng ngày');

-- 12. CHI TIET LICH: 18:00 bat, 23:00 DIM 70, 05:30 tat
INSERT INTO ChiTietLichVanHanh(maLich,thuTrongTuan,gioThucHien,hanhDong,mucSang)
SELECT l.maLich,v.thu,v.gio,v.hanhDong,v.mucSang
FROM LichVanHanh l
CROSS JOIN (VALUES
 (CAST(NULL AS TINYINT),CAST('18:00:00' AS TIME(0)),'BAT',CAST(NULL AS TINYINT)),
 (CAST(NULL AS TINYINT),CAST('23:00:00' AS TIME(0)),'DIM',CAST(70 AS TINYINT)),
 (CAST(NULL AS TINYINT),CAST('05:30:00' AS TIME(0)),'TAT',CAST(NULL AS TINYINT))
) v(thu,gio,hanhDong,mucSang)
WHERE l.tenLich=N'Lịch đèn Bạch Đằng hàng ngày'
 AND NOT EXISTS (SELECT 1 FROM ChiTietLichVanHanh x WHERE x.maLich=l.maLich AND x.gioThucHien=v.gio AND x.hanhDong=v.hanhDong);

-- Luu y: CanhBao / DuLieuGiamSatTu / DuLieuGiamSatDen / LenhDieuKhien se duoc sinh ra thuc te khi chay Simulator va dieu khien.
GO
-- KIEM TRA SO DONG CAC BANG DA CHEN
SELECT * FROM KhuVuc
SELECT * FROM TuChieuSang
SELECT * FROM TuyenChieuSang
SELECT * FROM DiemDen
SELECT * FROM NguoiDung
SELECT * FROM LichVanHanh
SELECT * FROM ChiTietLichVanHanh
SELECT * FROM CanhBao
select * from CauHinhCanhBao
select * from PhienDangNhap
select * from DuLieuGiamSatDen
select * from DuLieuGiamSatTu
SELECT 
    t.maTu,
    t.tenTu,
    tcs.maTuyen,
    tcs.tenTuyen,
    dd.maDen,
    dd.tenDen,
    dd.doSang,
    dd.trangThaiHoatDong
FROM TuChieuSang t
INNER JOIN TuyenChieuSang tcs ON t.maTu = tcs.maTu
INNER JOIN DiemDen dd ON tcs.maTuyen = dd.maTuyen
WHERE t.maTu = 'TC00001';
