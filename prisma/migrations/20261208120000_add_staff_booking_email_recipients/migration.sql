CREATE TABLE `StaffBookingEmailRecipient` (
  `key` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,

  INDEX `StaffBookingEmailRecipient_userId_idx`(`userId`),
  PRIMARY KEY (`key`),
  CONSTRAINT `StaffBookingEmailRecipient_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
