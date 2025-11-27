package Library;
import java.io.*;
import java.util.*;

public class Storage {

    public static List<String> readFile(String filename) {
        List<String> list = new ArrayList<>();
        File file = new File(filename);

        try {
            if (!file.exists()) file.createNewFile();

            BufferedReader br = new BufferedReader(new FileReader(file));
            String line;

            while ((line = br.readLine()) != null) {
                list.add(line);
            }
            br.close();

        } catch (Exception e) {
            System.out.println("Error reading file: " + e);
        }
        return list;
    }

    public static void appendToFile(String filename, String data) {
        try {
            BufferedWriter bw = new BufferedWriter(new FileWriter(filename, true));
            bw.write(data + "\n");
            bw.close();
        } catch (Exception e) {
            System.out.println("Error writing file: " + e);
        }
    }

    public static void overwriteFile(String filename, List<String> data) {
        try {
            BufferedWriter bw = new BufferedWriter(new FileWriter(filename));
            for (String line : data) {
                bw.write(line + "\n");
            }
            bw.close();
        } catch (Exception e) {
            System.out.println("Error overwriting file: " + e);
        }
    }
}
