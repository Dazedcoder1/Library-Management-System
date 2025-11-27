package Library;

import java.util.ArrayList;
import java.util.List;

public class removeMember {

    private LibrarySys lib;

    public removeMember(LibrarySys lib) {
        this.lib = lib;
    }

    // Remove Member by ID
    public removeMember(int memberId) {

        // Step 1: Check if member exists
        Member memberToRemove = null;
        for (Member m : lib.getMembers()) {
            if (m.getMemberId() == memberId) {
                memberToRemove = m;
                break;
            }
        }

        if (memberToRemove == null) {
            System.out.println("❌ Member ID not found!");
            return;
        }

        // Step 2: Check if member has issued books
        for (IssueRecord ir : lib.getIssuedBooks()) {
            if (ir.getMemberId() == memberId) {
                System.out.println("❌ Cannot remove member — they have issued books!");
                return;
            }
        }

        // Step 3: Remove member from list
        lib.getMembers().remove(memberToRemove);

        // Step 4: Save updated list into file
        saveMembersToFile();

        System.out.println("✅ Member removed successfully!");
    }

    private void saveMembersToFile() {
        List<String> updated = new ArrayList<>();
        for (Member m : lib.getMembers()) {
            updated.add(m.getMemberId() + " | " + m.getName());
        }
        Storage.overwriteFile("members.txt", updated);
    }
}
